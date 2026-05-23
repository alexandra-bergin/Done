import { google } from 'googleapis';
import type { calendar_v3 } from 'googleapis';
import { eq } from 'drizzle-orm';
import type {
  CalendarEvent,
  EventKind,
  IntegrationKind,
  RawItem,
  UnifiedRecord,
} from '@family-center/shared';
import type { AdapterContext, IntegrationAdapter } from '../../../core/IntegrationAdapter.js';
import { getAuthorizedClient } from '../oauth.js';
import { getDb } from '../../../db/client.js';
import { integrations as integrationsTable } from '../../../db/schema.js';

/**
 * Adapter id used by the registry, by `integrations.adapter_id`, and by
 * BullMQ job names. Keep stable — changing it would orphan stored rows.
 */
export const GOOGLE_CALENDAR_ADAPTER_ID = 'google_calendar';

const POLL_INTERVAL_SEC = 900; // 15 minutes
const SYNC_WINDOW_DAYS = 60;
const PAGE_SIZE = 250;

/**
 * Convert a Google Calendar `EventDateTime` into a JS Date plus the
 * all-day flag. Google returns either `dateTime` (RFC3339) for timed
 * events or `date` (YYYY-MM-DD) for all-day events.
 */
function parseEventDate(
  dt: calendar_v3.Schema$EventDateTime | undefined,
): { ts: Date | null; allDay: boolean } {
  if (!dt) return { ts: null, allDay: false };
  if (dt.dateTime) {
    return { ts: new Date(dt.dateTime), allDay: false };
  }
  if (dt.date) {
    // YYYY-MM-DD — interpret as start of day in UTC; downstream code
    // handles tz display via the household timezone.
    return { ts: new Date(`${dt.date}T00:00:00Z`), allDay: true };
  }
  return { ts: null, allDay: false };
}

/**
 * Heuristic: classify a Google Calendar event into one of our
 * `EventKind` buckets. Wave 2 will replace this with a smarter
 * classifier; for now we keep it cheap and deterministic.
 */
function classifyEvent(ev: calendar_v3.Schema$Event): EventKind {
  const haystack = `${ev.summary ?? ''} ${ev.description ?? ''} ${ev.location ?? ''}`.toLowerCase();
  if (/(practice|game|tournament|soccer|baseball|football|hockey|basketball|swim|tennis|lacrosse)/.test(haystack)) {
    return 'sports';
  }
  if (/(school|class|teacher|parent[- ]teacher|conference|pta|homework)/.test(haystack)) {
    return 'school';
  }
  if (/(birthday|party|rsvp)/.test(haystack)) {
    return 'party';
  }
  if (/(doctor|dentist|appointment|clinic|pediatric|vaccin|surgery)/.test(haystack)) {
    return 'medical';
  }
  if (/(flight|hotel|airbnb|trip|vacation|train|airport)/.test(haystack)) {
    return 'travel';
  }
  if (/(plumber|electrician|repair|cleaning|delivery|maintenance)/.test(haystack)) {
    return 'household';
  }
  return 'calendar';
}

export class GoogleCalendarAdapter implements IntegrationAdapter {
  readonly id = GOOGLE_CALENDAR_ADAPTER_ID;
  readonly kind: IntegrationKind = 'oauth';
  readonly displayName = 'Google Calendar';
  readonly pollIntervalSec = POLL_INTERVAL_SEC;

  /**
   * Lazy refresh: just touch the OAuth client to validate or refresh
   * the access token. Throws / flips the integration to
   * `reauth_required` if the refresh_token is dead.
   */
  async authenticate(ctx: AdapterContext): Promise<void> {
    await getAuthorizedClient(ctx.integrationId);
  }

  /**
   * Pull the next 60 days of events from the user's primary calendar.
   * Uses `singleEvents=true` so that recurring instances are expanded.
   * If `syncToken` is present in `ctx.config`, performs an incremental sync.
   * Falls back to full sync if the syncToken has expired (410 Gone).
   */
  async sync(ctx: AdapterContext, _since?: Date): Promise<RawItem[]> {
    const client = await getAuthorizedClient(ctx.integrationId);
    const calendar = google.calendar({ version: 'v3', auth: client });

    const syncToken = ctx.config.syncToken as string | undefined;
    const items: RawItem[] = [];
    let pageToken: string | undefined;

    try {
      do {
        const params: calendar_v3.Params$Resource$Events$List = {
          calendarId: 'primary',
          singleEvents: true,
          maxResults: PAGE_SIZE,
          showDeleted: true,
        };

        if (syncToken) {
          params.syncToken = syncToken;
        } else {
          const now = new Date();
          params.timeMin = now.toISOString();
          params.timeMax = new Date(
            now.getTime() + SYNC_WINDOW_DAYS * 24 * 60 * 60 * 1000,
          ).toISOString();
          params.orderBy = 'startTime';
        }

        if (pageToken) params.pageToken = pageToken;

        const resp = await calendar.events.list(params);
        if (resp.data.timeZone) {
          ctx.config.calendarTimeZone = resp.data.timeZone;
        }
        const events = resp.data.items ?? [];
        for (const ev of events) {
          if (!ev.id) continue;
          items.push({
            externalId: ev.id,
            payload: ev,
            receivedAt: new Date(),
          });
        }
        pageToken = resp.data.nextPageToken ?? undefined;
        if (!pageToken && resp.data.nextSyncToken) {
          ctx.config.syncToken = resp.data.nextSyncToken;
        }
      } while (pageToken);
    } catch (err: any) {
      if (
        syncToken &&
        (err.code === 410 ||
          err.message?.includes('410') ||
          err.response?.status === 410)
      ) {
        // Sync token is invalid/expired. Clear it and perform full sync.
        delete ctx.config.syncToken;
        return this.sync(ctx, _since);
      }
      throw err;
    }

    return items;
  }

  /**
   * Convert a single `RawItem` (whose payload is a
   * `calendar_v3.Schema$Event`) into a UnifiedRecord. Cancelled events
   * are dropped — caller can detect by checking the resulting array
   * length.
   */
  normalize(raw: RawItem, ctx: AdapterContext): UnifiedRecord[] {
    const ev = raw.payload as calendar_v3.Schema$Event;
    if (!ev || ev.status === 'cancelled') return [];

    const start = parseEventDate(ev.start ?? undefined);
    const end = parseEventDate(ev.end ?? undefined);
    if (!start.ts) return [];

    const ownerMemberIds = ctx.ownerMemberId ? [ctx.ownerMemberId] : [];
    const now = new Date();

    const event: CalendarEvent = {
      id: '', // assigned at insert time by syncJob; updates keep existing id
      sourceIntegrationId: ctx.integrationId,
      sourceExternalId: raw.externalId,
      title: ev.summary?.trim() || '(untitled)',
      description: ev.description ?? null,
      startTs: start.ts,
      endTs: end.ts,
      allDay: start.allDay,
      location: ev.location ?? null,
      ownerMemberIds,
      kind: classifyEvent(ev),
      metadata: {
        gcalEtag: ev.etag ?? null,
        gcalHtmlLink: ev.htmlLink ?? null,
        gcalStatus: ev.status ?? null,
        organizer: ev.organizer?.email ?? null,
        attendees:
          ev.attendees?.map((a) => ({
            email: a.email ?? null,
            responseStatus: a.responseStatus ?? null,
          })) ?? [],
      },
      createdAt: now,
      updatedAt: now,
    };

    return [{ type: 'event', data: event }];
  }
}

export const googleCalendarAdapter = new GoogleCalendarAdapter();
