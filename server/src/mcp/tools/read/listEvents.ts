import { and, asc, eq, gte, lt } from 'drizzle-orm';
import { z } from 'zod';
import type { CalendarEvent, EventKind, ToolDefinition } from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import { events } from '../../../db/schema.js';

/**
 * `list_events` — range query over the local DB's `events` table.
 *
 * IMPORTANT: this tool reads the *aggregated local DB* — it returns events
 * from EVERY integration (Google Calendar, TeamSnap, school, parsed party
 * invitations, etc.), not just Google Calendar. Wave 1 stream 1.1 owns a
 * separate `create_event` write tool that hits the Google Calendar API
 * directly. The Calendar adapter does NOT register its own `list_events`;
 * this is the single source of truth for reading events. The chat agent and
 * MCP clients should use this for any "what's happening" style question.
 */

const eventKindSchema: z.ZodType<EventKind> = z.enum([
  'calendar',
  'sports',
  'school',
  'party',
  'medical',
  'travel',
  'household',
  'other',
]);

const inputSchema = z.object({
  from: z
    .string()
    .datetime({ offset: true })
    .optional()
    .describe('Inclusive lower bound (ISO 8601). Defaults to start of today (UTC).'),
  to: z
    .string()
    .datetime({ offset: true })
    .optional()
    .describe('Exclusive upper bound (ISO 8601). Defaults to from + 7 days.'),
  member_id: z
    .string()
    .optional()
    .describe('Family member id; matches if event.ownerMemberIds contains this id.'),
  kind: eventKindSchema.optional().describe('Filter by event kind.'),
});

export type ListEventsInput = z.infer<typeof inputSchema>;
export type ListEventsOutput = CalendarEvent[];

const MAX_LIMIT = 200;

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

function defaultFrom(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
}

async function handler(input: ListEventsInput): Promise<ListEventsOutput> {
  const parsed = inputSchema.parse(input);
  const from = parsed.from ? new Date(parsed.from) : defaultFrom();
  const to = parsed.to ? new Date(parsed.to) : new Date(from.getTime() + 7 * 24 * 60 * 60 * 1000);

  const conditions = [gte(events.startTs, from), lt(events.startTs, to)];
  if (parsed.kind) conditions.push(eq(events.kind, parsed.kind));

  const db = getDb();
  const rows = await db
    .select()
    .from(events)
    .where(and(...conditions))
    .orderBy(asc(events.startTs))
    .limit(MAX_LIMIT);

  // ownerMemberIds is a JSON array column — filter in JS.
  const filtered = parsed.member_id
    ? rows.filter((r) => r.ownerMemberIds.includes(parsed.member_id as string))
    : rows;

  return filtered.map(rowToCalendarEvent);
}

export const listEventsTool: ToolDefinition<ListEventsInput, ListEventsOutput> = {
  name: 'list_events',
  description:
    'List events from the local family-center DB across all integrations within an optional date range and member/kind filter. Default window is today through +7 days. Returns up to 200 events ordered by start time.',
  kind: 'read',
  requiresConfirmation: false,
  inputSchema,
  handler,
};
