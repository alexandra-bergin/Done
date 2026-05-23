import { and, asc, gte, lt } from 'drizzle-orm';
import { z } from 'zod';
import type { CalendarEvent, ToolDefinition } from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import { events, households } from '../../../db/schema.js';

/**
 * `get_today` — returns today's events for the household, optionally filtered
 * to a single family member. "Today" is computed in the household timezone
 * (read from the first row of `households`, default America/New_York).
 *
 * Read-only; no confirmation required.
 */

const inputSchema = z.object({
  member_id: z.string().optional().describe('Optional family member id to filter events to.'),
});

export type GetTodayInput = z.infer<typeof inputSchema>;
export type GetTodayOutput = CalendarEvent[];

async function getHouseholdTimezone(): Promise<string> {
  const db = getDb();
  const rows = await db.select({ timezone: households.timezone }).from(households).limit(1);
  return rows[0]?.timezone ?? 'America/New_York';
}

/**
 * Compute the [start, end) UTC instants for today in the given IANA timezone.
 * Uses Intl.DateTimeFormat to avoid pulling in a TZ library.
 */
function todayWindowInTz(tz: string, now: Date = new Date()): { start: Date; end: Date } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(now).reduce<Record<string, string>>((acc, p) => {
    if (p.type !== 'literal') acc[p.type] = p.value;
    return acc;
  }, {});

  // Parts express "local time in tz". Reconstruct two UTC instants by computing
  // the offset implied by `now` and the local-time parts.
  const year = Number(parts['year'] ?? '1970');
  const month = Number(parts['month'] ?? '01');
  const day = Number(parts['day'] ?? '01');
  const hourRaw = parts['hour'] ?? '00';
  const hour = Number(hourRaw === '24' ? '00' : hourRaw);
  const minute = Number(parts['minute'] ?? '00');
  const second = Number(parts['second'] ?? '00');

  // UTC ms that, when interpreted in tz, is equal to `now` per Intl.
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetMs = asUtc - now.getTime();

  const startUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0) - offsetMs;
  const endUtcMs = startUtcMs + 24 * 60 * 60 * 1000;

  return { start: new Date(startUtcMs), end: new Date(endUtcMs) };
}

function rowToCalendarEvent(row: typeof events.$inferSelect): CalendarEvent {
  return {
    id: row.id,
    sourceIntegrationId: row.sourceIntegrationId,
    sourceExternalId: row.sourceExternalId,
    title: row.title,
    description: row.description,
    startTs: row.startTs,
    endTs: row.endTs,
    allDay: row.allDay,
    location: row.location,
    ownerMemberIds: row.ownerMemberIds,
    kind: row.kind,
    metadata: row.metadata,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function handler(input: GetTodayInput): Promise<GetTodayOutput> {
  const parsed = inputSchema.parse(input);
  const tz = await getHouseholdTimezone();
  const { start, end } = todayWindowInTz(tz);

  const db = getDb();
  const rows = await db
    .select()
    .from(events)
    .where(and(gte(events.startTs, start), lt(events.startTs, end)))
    .orderBy(asc(events.startTs));

  const filtered = parsed.member_id
    ? rows.filter((r) => r.ownerMemberIds.includes(parsed.member_id as string))
    : rows;

  return filtered.map(rowToCalendarEvent);
}

export const getTodayTool: ToolDefinition<GetTodayInput, GetTodayOutput> = {
  name: 'get_today',
  description:
    "Return today's events from the local family-center DB (across all calendar/sport/school/party integrations), optionally filtered to a single family member. Date is computed in the household timezone.",
  kind: 'read',
  requiresConfirmation: false,
  inputSchema,
  handler,
};
