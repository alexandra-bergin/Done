import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { google, type gmail_v1 } from 'googleapis';
import type { RawItem } from '@family-center/shared';
import type { AdapterContext } from '../../../core/IntegrationAdapter.js';
import { getDb } from '../../../db/client.js';
import {
  credentials as credentialsTable,
  emailMessages,
  integrations as integrationsTable,
} from '../../../db/schema.js';
import { decryptJson, encryptJson } from '../../../auth/tokenStore.js';
import { logger } from '../../../lib/logger.js';
import { getAuthorizedClient } from '../oauth.js';
import {
  decodeBase64Url,
  extractBodies,
  headerValue,
  parseAddressList,
} from './adapter.js';

/** Max page size accepted by `users.messages.list`. */
const MAX_RESULTS_PER_PAGE = 100;
/** Hard cap on total messages per sync run to keep memory bounded. */
const MAX_MESSAGES_PER_SYNC = 1000;
/**
 * Gmail "newer_than" query honoured by stream 1.2 spec. Wave 2 may
 * tighten this once a watermark / history-id strategy lands.
 */
const RECENT_QUERY = 'newer_than:30d';

/**
 * Pull Gmail messages from the last 30 days into `email_messages`.
 * Idempotent on `(integrationId, gmail_message_id)` — re-running on the
 * same data inserts zero new rows. Returns the raw Gmail payloads so the
 * adapter caller (or the worker job that drives sync) can hand them to
 * `normalize()` for in-process indexing without re-fetching.
 */
export async function syncGmail(ctx: AdapterContext): Promise<RawItem[]> {
  const oauth2 = await getAuthorizedClient(ctx.integrationId);
  const gmail = google.gmail({ version: 'v1', auth: oauth2 });
  const db = getDb();

  const ids = await listRecentMessageIds(gmail);
  const out: RawItem[] = [];

  for (const id of ids) {
    // Idempotent: skip messages we've already stored. We deliberately do
    // NOT update existing rows — Wave 2 owns `parsedAt` / `classification`.
    const existing = await db
      .select({ id: emailMessages.id })
      .from(emailMessages)
      .where(
        and(
          eq(emailMessages.integrationId, ctx.integrationId),
          eq(emailMessages.gmailMessageId, id),
        ),
      )
      .limit(1);
    if (existing.length > 0) {
      continue;
    }

    let msg: gmail_v1.Schema$Message;
    try {
      const res = await gmail.users.messages.get({
        userId: 'me',
        id,
        format: 'full',
      });
      msg = res.data;
    } catch (err) {
      // A single message failing should not abort the whole sync; log
      // (via lastError on the integration row, set by the caller) and
      // skip. We intentionally swallow here so the loop keeps going.
      logger.error(
        { messageId: id, err: err instanceof Error ? err.message : String(err) },
        'gmail sync: failed to fetch message',
      );
      continue;
    }

    const headers = msg.payload?.headers ?? [];
    const subject = headerValue(headers, 'Subject') ?? '';
    const fromAddr = headerValue(headers, 'From') ?? '';
    const toAddrs = parseAddressList(headerValue(headers, 'To'));
    const { bodyText, bodyHtml } = extractBodies(msg.payload ?? null);
    const receivedAt = msg.internalDate
      ? new Date(Number(msg.internalDate))
      : new Date();
    const labels = msg.labelIds ?? [];

    await db
      .insert(emailMessages)
      .values({
        id: randomUUID(),
        integrationId: ctx.integrationId,
        gmailMessageId: msg.id ?? id,
        threadId: msg.threadId ?? '',
        receivedAt,
        fromAddr,
        toAddrs,
        subject,
        bodyText,
        bodyHtml,
        labels,
        // parsedAt left null on purpose — Wave 2 sets it.
        parsedAt: null,
        createdAt: new Date(),
      })
      // Defence-in-depth against a concurrent sync writing the same id.
      .onConflictDoNothing({
        target: [emailMessages.integrationId, emailMessages.gmailMessageId],
      });

    out.push({
      externalId: msg.id ?? id,
      payload: msg,
      receivedAt,
    });
  }

  return out;
}

/**
 * Page through `users.messages.list` collecting message IDs until we
 * exhaust the result set, hit `MAX_MESSAGES_PER_SYNC`, or run out of
 * `nextPageToken`s. Body fetching happens later in the caller.
 */
async function listRecentMessageIds(
  gmail: gmail_v1.Gmail,
): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const res = await gmail.users.messages.list({
      userId: 'me',
      q: RECENT_QUERY,
      maxResults: MAX_RESULTS_PER_PAGE,
      pageToken,
    });
    for (const m of res.data.messages ?? []) {
      if (m.id) ids.push(m.id);
      if (ids.length >= MAX_MESSAGES_PER_SYNC) {
        return ids;
      }
    }
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);
  return ids;
}

// Re-export decode helper so callers writing tests can hit it without
// importing the adapter module directly.
export { decodeBase64Url };

export interface GmailSyncResult {
  integrationId: string;
  rawCount: number;
  durationMs: number;
}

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

async function listActiveIntegrationIds(): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ id: integrationsTable.id })
    .from(integrationsTable)
    .where(
      and(
        eq(integrationsTable.adapterId, 'google-gmail'),
        eq(integrationsTable.status, 'active'),
      ),
    );
  return rows.map((r) => r.id);
}

export async function syncGmailIntegration(
  integrationId: string,
): Promise<GmailSyncResult> {
  const startedAt = Date.now();
  const db = getDb();

  try {
    const ctx = await buildContext(integrationId);
    // Authenticate/refresh token
    const oauth2 = await getAuthorizedClient(integrationId);
    const gmail = google.gmail({ version: 'v1', auth: oauth2 });
    await gmail.users.getProfile({ userId: 'me' });

    const raw = await syncGmail(ctx);

    await db
      .update(integrationsTable)
      .set({
        lastSyncAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(integrationsTable.id, integrationId));

    return {
      integrationId,
      rawCount: raw.length,
      durationMs: Date.now() - startedAt,
    };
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
}

export async function syncAllGmail(): Promise<GmailSyncResult[]> {
  const ids = await listActiveIntegrationIds();
  const results: GmailSyncResult[] = [];
  for (const id of ids) {
    try {
      results.push(await syncGmailIntegration(id));
    } catch (err) {
      logger.error(
        { integrationId: id, err: err instanceof Error ? err.message : String(err) },
        'google_gmail: sync failed',
      );
    }
  }
  return results;
}
