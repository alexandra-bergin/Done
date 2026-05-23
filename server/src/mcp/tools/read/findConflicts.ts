import { and, asc, gte, lt } from 'drizzle-orm';
import { z } from 'zod';
import type { CalendarEvent, ToolDefinition } from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import { events, familyMembers } from '../../../db/schema.js';

/**
 * `find_conflicts` — surfaces overlapping events for the same family member
 * within a window. One SQL pass over events, then O(n log n) interval-overlap
 * detection in JS per member.
 */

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
});

export type FindConflictsInput = z.infer<typeof inputSchema>;

export interface MemberConflict {
  memberId: string;
  memberName: string;
  events: CalendarEvent[];
}

export type FindConflictsOutput = MemberConflict[];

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

function startOfTodayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Returns the subset of `evts` (sorted by start) that overlaps with at least
 * one other entry. All-day events span the whole day; events with a null
 * `endTs` are treated as 60-minute placeholders so we do not infinite-overlap.
 */
function overlapsWithin(evts: CalendarEvent[]): CalendarEvent[] {
  const sorted = [...evts].sort((a, b) => a.startTs.getTime() - b.startTs.getTime());
  const inConflict = new Set<string>();

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    if (!a) continue;
    const aEnd = effectiveEnd(a);
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (!b) continue;
      // Sorted by start, so once b.startTs >= aEnd, no further events overlap a.
      if (b.startTs.getTime() >= aEnd) break;
      inConflict.add(a.id);
      inConflict.add(b.id);
    }
  }

  return sorted.filter((e) => inConflict.has(e.id));
}

function effectiveEnd(e: CalendarEvent): number {
  if (e.endTs) return e.endTs.getTime();
  if (e.allDay) {
    const start = e.startTs;
    const end = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + 1, 0, 0, 0),
    );
    return end.getTime();
  }
  return e.startTs.getTime() + 60 * 60 * 1000;
}

async function handler(input: FindConflictsInput): Promise<FindConflictsOutput> {
  const parsed = inputSchema.parse(input);
  const from = parsed.from ? new Date(parsed.from) : startOfTodayUtc();
  const to = parsed.to ? new Date(parsed.to) : new Date(from.getTime() + 7 * 24 * 60 * 60 * 1000);

  const db = getDb();
  const [eventRows, memberRows] = await Promise.all([
    db
      .select()
      .from(events)
      .where(and(gte(events.startTs, from), lt(events.startTs, to)))
      .orderBy(asc(events.startTs)),
    db.select().from(familyMembers),
  ]);

  const memberNameById = new Map(memberRows.map((m) => [m.id, m.name] as const));

  // Bucket events per member id (an event may belong to multiple owners).
  const perMember = new Map<string, CalendarEvent[]>();
  for (const row of eventRows) {
    const evt = rowToCalendarEvent(row);
    for (const memberId of evt.ownerMemberIds) {
      const bucket = perMember.get(memberId) ?? [];
      bucket.push(evt);
      perMember.set(memberId, bucket);
    }
  }

  const result: FindConflictsOutput = [];
  for (const [memberId, evts] of perMember) {
    if (evts.length < 2) continue;
    const conflicts = overlapsWithin(evts);
    if (conflicts.length === 0) continue;
    result.push({
      memberId,
      memberName: memberNameById.get(memberId) ?? '(unknown)',
      events: conflicts,
    });
  }

  // Stable order: by member name.
  result.sort((a, b) => a.memberName.localeCompare(b.memberName));
  return result;
}

export const findConflictsTool: ToolDefinition<FindConflictsInput, FindConflictsOutput> = {
  name: 'find_conflicts',
  description:
    'Detect overlapping events for the same family member within a date range (default: today through +7 days). Returns one entry per member with at least one conflicting pair, listing the involved events.',
  kind: 'read',
  requiresConfirmation: false,
  inputSchema,
  handler,
};
