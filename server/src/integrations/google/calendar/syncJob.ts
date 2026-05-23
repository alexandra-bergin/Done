import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { google } from 'googleapis';
import type { CalendarEvent, UnifiedRecord } from '@family-center/shared';
import type { AdapterContext } from '../../../core/IntegrationAdapter.js';
import { getDb } from '../../../db/client.js';
import {
  credentials as credentialsTable,
  events as eventsTable,
  integrations as integrationsTable,
  households as householdsTable,
} from '../../../db/schema.js';
import { decryptJson, encryptJson } from '../../../auth/tokenStore.js';
import { logger } from '../../../lib/logger.js';
import { getAuthorizedClient } from '../oauth.js';
import {
  GOOGLE_CALENDAR_ADAPTER_ID,
  googleCalendarAdapter,
} from './adapter.js';

export interface SyncResult {
  integrationId: string;
  rawCount: number;
  inserted: number;
  updated: number;
  skipped: number;
  durationMs: number;
}

/**
 * Build the `AdapterContext` for a particular integration row. The
 * `getCredentials`/`setCredentials` callbacks read/write the encrypted
 * blob in the `credentials` table — most callers shouldn't touch them
 * directly (the adapter uses `oauth.ts` helpers), but we expose them
 * here to keep parity with the foundation interface.
 */
async function buildContext(integrationId: string): Promise<AdapterContext> {
  const db = getDb();
  const rows = await db
    .select()
    .from(integrationsTable)
    .where(eq(integrationsTable.id, integrationId));
  const integration = rows[0];
  if (!integration) {
    throw new Error(`Integration ${integrationId} not found`);
  }

  return {
    integrationId,
    ownerMemberId: integration.ownerMemberId ?? null,
    config: integration.config ?? {},
    getCredentials: async () => {
      const credRows = await db
        .select()
        .from(credentialsTable)
        .where(eq(credentialsTable.integrationId, integrationId));
      const row = credRows[0];
      if (!row) return {};
      return decryptJson<Record<string, unknown>>({
        encryptedBlob: row.encryptedBlob,
        iv: row.iv,
      });
    },
    setCredentials: async (next: Record<string, unknown>) => {
      const blob = encryptJson(next);
      const expiry =
        typeof next.expiry_date === 'number' ? new Date(next.expiry_date) : null;
      const now = new Date();
      const existing = await db
        .select()
        .from(credentialsTable)
        .where(eq(credentialsTable.integrationId, integrationId));
      if (existing[0]) {
        await db
          .update(credentialsTable)
          .set({
            encryptedBlob: blob.encryptedBlob,
            iv: blob.iv,
            expiresAt: expiry,
            updatedAt: now,
          })
          .where(eq(credentialsTable.integrationId, integrationId));
      } else {
        await db.insert(credentialsTable).values({
          integrationId,
          encryptedBlob: blob.encryptedBlob,
          iv: blob.iv,
          expiresAt: expiry,
          updatedAt: now,
        });
      }
    },
  };
}

/**
 * Look up every `integrations` row whose `adapter_id` is
 * `google_calendar` and whose status is `active`. Sync is skipped for
 * `pending`, `reauth_required`, `error`, and `disabled` rows — the
 * OAuth callback flips a row to `active`, and a refresh failure flips
 * it back.
 */
async function listActiveIntegrationIds(): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ id: integrationsTable.id })
    .from(integrationsTable)
    .where(
      and(
        eq(integrationsTable.adapterId, GOOGLE_CALENDAR_ADAPTER_ID),
        eq(integrationsTable.status, 'active'),
      ),
    );
  return rows.map((r) => r.id);
}

/**
 * Upsert a CalendarEvent into the `events` table keyed on
 * `(source_integration_id, source_external_id)`. On insert we
 * generate a fresh `id`; on update we preserve the existing one.
 */
async function upsertEvent(event: CalendarEvent): Promise<'inserted' | 'updated'> {
  const db = getDb();
  const existingRows = await db
    .select({ id: eventsTable.id, createdAt: eventsTable.createdAt })
    .from(eventsTable)
    .where(
      and(
        eq(eventsTable.sourceIntegrationId, event.sourceIntegrationId),
        eq(eventsTable.sourceExternalId, event.sourceExternalId),
      ),
    );
  const existing = existingRows[0];
  const now = new Date();

  if (existing) {
    await db
      .update(eventsTable)
      .set({
        title: event.title,
        description: event.description,
        startTs: event.startTs,
        endTs: event.endTs,
        allDay: event.allDay,
        location: event.location,
        ownerMemberIds: event.ownerMemberIds,
        kind: event.kind,
        metadata: event.metadata,
        updatedAt: now,
      })
      .where(eq(eventsTable.id, existing.id));
    return 'updated';
  }

  await db.insert(eventsTable).values({
    id: randomUUID(),
    sourceIntegrationId: event.sourceIntegrationId,
    sourceExternalId: event.sourceExternalId,
    title: event.title,
    description: event.description,
    startTs: event.startTs,
    endTs: event.endTs,
    allDay: event.allDay,
    location: event.location,
    ownerMemberIds: event.ownerMemberIds,
    kind: event.kind,
    metadata: event.metadata,
    createdAt: now,
    updatedAt: now,
  });
  return 'inserted';
}

/**
 * Sync exactly one Google Calendar integration. Pull events, normalize
 * them, upsert each into the `events` table, and stamp `lastSyncAt` /
 * `lastError` on the integration row. Errors are swallowed into the
 * result — callers can inspect or re-throw based on context.
 */
export async function syncGoogleCalendarIntegration(
  integrationId: string,
): Promise<SyncResult> {
  const startedAt = Date.now();
  const db = getDb();

  let rawCount = 0;
  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  try {
    const ctx = await buildContext(integrationId);
    await googleCalendarAdapter.authenticate(ctx);
    const raw = await googleCalendarAdapter.sync(ctx);
    rawCount = raw.length;

    for (const item of raw) {
      const ev = item.payload as any;
      if (ev && ev.status === 'cancelled') {
        await db
          .delete(eventsTable)
          .where(
            and(
              eq(eventsTable.sourceIntegrationId, integrationId),
              eq(eventsTable.sourceExternalId, item.externalId),
            ),
          );
        updated++;
        continue;
      }

      const records: UnifiedRecord[] = googleCalendarAdapter.normalize(item, ctx);
      if (records.length === 0) {
        skipped++;
        continue;
      }
      for (const rec of records) {
        if (rec.type !== 'event') {
          skipped++;
          continue;
        }
        const result = await upsertEvent(rec.data);
        if (result === 'inserted') inserted++;
        else updated++;
      }
    }

    // Set up or renew Google Calendar watch webhook channel
    const publicBaseUrl = process.env.PUBLIC_BASE_URL;
    if (publicBaseUrl) {
      const now = Date.now();
      const config = ctx.config as Record<string, any>;
      const watchExp = config.watchExpiration;
      // Renew if expiration is missing, or expiring in less than 24 hours
      const needsWatch = !watchExp || now > (Number(watchExp) - 24 * 60 * 60 * 1000);

      if (needsWatch) {
        try {
          const client = await getAuthorizedClient(integrationId);
          const calendar = google.calendar({ version: 'v3', auth: client });
          const channelId = randomUUID();

          if (config.watchChannelId && config.watchResourceId) {
            try {
              await calendar.channels.stop({
                requestBody: {
                  id: config.watchChannelId,
                  resourceId: config.watchResourceId,
                },
              });
            } catch (stopErr) {
              logger.warn(
                { integrationId, err: stopErr instanceof Error ? stopErr.message : String(stopErr) },
                'google_calendar: failed to stop old watch channel',
              );
            }
          }

          const watchResp = await calendar.events.watch({
            calendarId: 'primary',
            requestBody: {
              id: channelId,
              type: 'web_hook',
              address: `${publicBaseUrl.replace(/\/$/, '')}/webhooks/google-calendar/${integrationId}`,
            },
          });

          config.watchChannelId = channelId;
          config.watchResourceId = watchResp.data.resourceId ?? undefined;
          config.watchExpiration = watchResp.data.expiration
            ? Number(watchResp.data.expiration)
            : undefined;
        } catch (watchErr) {
          logger.error(
            { integrationId, err: watchErr instanceof Error ? watchErr.message : String(watchErr) },
            'google_calendar: failed to register watch channel',
          );
        }
      }
    }

    const calendarTimeZone = ctx.config.calendarTimeZone as string | undefined;
    if (calendarTimeZone) {
      await db.update(householdsTable).set({ timezone: calendarTimeZone });
    }

    await db
      .update(integrationsTable)
      .set({
        config: ctx.config,
        lastSyncAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(integrationsTable.id, integrationId));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(integrationsTable)
      .set({
        lastError: message,
        updatedAt: new Date(),
      })
      .where(eq(integrationsTable.id, integrationId));
    throw err;
  }

  return {
    integrationId,
    rawCount,
    inserted,
    updated,
    skipped,
    durationMs: Date.now() - startedAt,
  };
}

/**
 * BullMQ / cron entry point. Sync every active Google Calendar
 * integration sequentially. Returns one `SyncResult` per integration
 * (including ones that errored — the error is surfaced via
 * `integrations.lastError`, the sync result will not be returned for
 * them because we re-throw inside `syncGoogleCalendarIntegration`).
 */
export async function syncAllGoogleCalendars(): Promise<SyncResult[]> {
  const ids = await listActiveIntegrationIds();
  const results: SyncResult[] = [];
  for (const id of ids) {
    try {
      results.push(await syncGoogleCalendarIntegration(id));
    } catch (err) {
      // Per-integration errors are already persisted on the row; we
      // log and continue so one bad account doesn't block the others.
      logger.error(
        { integrationId: id, err: err instanceof Error ? err.message : String(err) },
        'google_calendar: sync failed',
      );
    }
  }
  return results;
}
