import { and, asc, gte, like, lt } from 'drizzle-orm';
import { z } from 'zod';
import type { CalendarEvent, FamilyMember, ToolDefinition } from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import { events, familyMembers } from '../../../db/schema.js';

/**
 * `get_kid_schedule` — resolves a kid by case-insensitive name match and
 * returns their next N days of events from the local DB.
 */

const inputSchema = z.object({
  kid_name: z.string().min(1).describe("Kid's name; case-insensitive substring match."),
  days: z
    .number()
    .int()
    .positive()
    .max(60)
    .optional()
    .describe('Number of days from today (UTC). Defaults to 7.'),
});

export type GetKidScheduleInput = z.infer<typeof inputSchema>;

export interface GetKidScheduleOutput {
  kid: FamilyMember;
  events: CalendarEvent[];
}

function rowToFamilyMember(row: typeof familyMembers.$inferSelect): FamilyMember {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    color: row.color,
    dob: row.dob,
    createdAt: row.createdAt,
  };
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

function startOfTodayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

async function handler(input: GetKidScheduleInput): Promise<GetKidScheduleOutput> {
  const parsed = inputSchema.parse(input);
  const days = parsed.days ?? 7;

  const db = getDb();

  // Resolve kid by case-insensitive substring match. SQLite LIKE is case-insensitive
  // for ASCII by default. Prefer kid role; fall back to any member if not found.
  const candidates = await db
    .select()
    .from(familyMembers)
    .where(like(familyMembers.name, `%${parsed.kid_name}%`));

  if (candidates.length === 0) {
    throw new Error(`No family member matched name "${parsed.kid_name}".`);
  }

  const kidRow =
    candidates.find((c) => c.role === 'kid') ?? (candidates[0] as typeof familyMembers.$inferSelect);
  const kid = rowToFamilyMember(kidRow);

  const from = startOfTodayUtc();
  const to = new Date(from.getTime() + days * 24 * 60 * 60 * 1000);

  const rows = await db
    .select()
    .from(events)
    .where(and(gte(events.startTs, from), lt(events.startTs, to)))
    .orderBy(asc(events.startTs));

  // ownerMemberIds is JSON array — filter in memory.
  const kidEvents = rows
    .filter((r) => r.ownerMemberIds.includes(kid.id))
    .map(rowToCalendarEvent);

  return { kid, events: kidEvents };
}

export const getKidScheduleTool: ToolDefinition<GetKidScheduleInput, GetKidScheduleOutput> = {
  name: 'get_kid_schedule',
  description:
    "Return one kid's events for the next N days (default 7). Resolves the kid by case-insensitive name match against family_members.",
  kind: 'read',
  requiresConfirmation: false,
  inputSchema,
  handler,
};
