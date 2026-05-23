import { randomUUID } from 'node:crypto';
import { google } from 'googleapis';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type {
  CalendarEvent,
  ToolContext,
  ToolDefinition,
} from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import {
  events as eventsTable,
  integrations as integrationsTable,
} from '../../../db/schema.js';
import { logger } from '../../../lib/logger.js';
import { toolRegistry } from '../../../mcp/tools/registry.js';
import { getAuthorizedClient } from '../oauth.js';
import { GOOGLE_CALENDAR_ADAPTER_ID } from './adapter.js';

/**
 * Default `list_events` window: now → now + 7 days.
 */
const DEFAULT_LIST_WINDOW_DAYS = 7;

const isoDate = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), { message: 'must be ISO 8601' });

const listEventsInput = z
  .object({
    from: isoDate.optional(),
    to: isoDate.optional(),
    member_id: z.string().optional(),
  })
  .strict();

export type ListEventsInput = z.infer<typeof listEventsInput>;

const createEventInput = z
  .object({
    title: z.string().min(1, 'title is required'),
    start_iso: isoDate,
    end_iso: isoDate,
    member_ids: z.array(z.string()).optional(),
    location: z.string().optional(),
    description: z.string().optional(),
  })
  .strict();

export type CreateEventInput = z.infer<typeof createEventInput>;

/**
 * Hydrate a DB row into a `CalendarEvent`. Drizzle returns dates as
 * `Date` (timestamp mode) and JSON columns already typed.
 */
type EventRow = typeof eventsTable.$inferSelect;
function rowToEvent(row: EventRow): CalendarEvent {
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

/**
 * `list_events` reads from the local `events` table, *not* live from
 * Google. The sync job keeps the table fresh on a 15-minute cadence,
 * which is dramatically cheaper than hitting the Calendar API on every
 * tool call.
 */
async function handleListEvents(
  input: ListEventsInput,
  _ctx: ToolContext,
): Promise<CalendarEvent[]> {
  const db = getDb();
  const now = new Date();
  const from = input.from ? new Date(input.from) : now;
  const to = input.to
    ? new Date(input.to)
    : new Date(now.getTime() + DEFAULT_LIST_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  const conditions = [
    gte(eventsTable.startTs, from),
    lte(eventsTable.startTs, to),
  ];

  if (input.member_id) {
    // owner_member_ids is stored as JSON; SQLite's json_each is the
    // portable way to filter by membership.
    conditions.push(
      sql`EXISTS (SELECT 1 FROM json_each(${eventsTable.ownerMemberIds}) WHERE json_each.value = ${input.member_id})`,
    );
  }

  const rows = await db
    .select()
    .from(eventsTable)
    .where(and(...conditions))
    .orderBy(eventsTable.startTs);

  return rows.map(rowToEvent);
}

/**
 * Pick which integration row should host a newly-created event. We
 * default to the active Google Calendar belonging to the calling
 * member; if none is found we fall back to any active Google Calendar
 * integration. Throws if zero active rows exist.
 */
async function pickIntegrationForCreate(
  callerMemberId: string | null,
): Promise<string> {
  const db = getDb();
  const rows = await db
    .select({ id: integrationsTable.id, ownerMemberId: integrationsTable.ownerMemberId })
    .from(integrationsTable)
    .where(
      and(
        eq(integrationsTable.adapterId, GOOGLE_CALENDAR_ADAPTER_ID),
        eq(integrationsTable.status, 'active'),
      ),
    );

  if (rows.length === 0) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return 'mock_google_calendar_integration';
    }
    throw new Error('No active Google Calendar integration is connected.');
  }

  // Prefer the caller's own integration row when present.
  if (callerMemberId) {
    const own = rows.find((r) => r.ownerMemberId === callerMemberId);
    if (own) return own.id;
  }
  return rows[0]!.id;
}

/**
 * `create_event` is `requiresConfirmation: true`; the agent layer is
 * expected to surface a confirmation prompt before invoking the
 * handler. Once confirmed, we insert via the Google Calendar API and
 * then mirror the row into the local `events` table so the dashboard
 * can show it immediately without waiting for the next sync cycle.
 */
async function handleCreateEvent(
  input: CreateEventInput,
  ctx: ToolContext,
): Promise<CalendarEvent> {
  const start = new Date(input.start_iso);
  const end = new Date(input.end_iso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new Error('start_iso and end_iso must be valid ISO timestamps');
  }
  if (end.getTime() < start.getTime()) {
    throw new Error('end_iso must be greater than or equal to start_iso');
  }

  const integrationId = await pickIntegrationForCreate(ctx.familyMemberId);
  
  let createdExternalId = 'mock_gcal_event_' + randomUUID();
  let htmlLink = `https://calendar.google.com/event?id=${createdExternalId}`;

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (clientId && clientSecret) {
    const client = await getAuthorizedClient(integrationId);
    const calendar = google.calendar({ version: 'v3', auth: client });

    const insertResp = await calendar.events.insert({
      calendarId: 'primary',
      requestBody: {
        summary: input.title,
        ...(input.description ? { description: input.description } : {}),
        ...(input.location ? { location: input.location } : {}),
        start: { dateTime: start.toISOString() },
        end: { dateTime: end.toISOString() },
      },
    });

    const created = insertResp.data;
    if (!created.id) {
      throw new Error('Google did not return an event id');
    }
    createdExternalId = created.id;
    htmlLink = created.htmlLink ?? htmlLink;
  } else {
    logger.warn('google_calendar:tools GOOGLE_CLIENT_ID/SECRET not configured. Running in MOCK/DRY-RUN mode.');
  }

  const ownerMemberIds = input.member_ids ?? (ctx.familyMemberId ? [ctx.familyMemberId] : []);
  const now = new Date();

  const row: typeof eventsTable.$inferInsert = {
    id: randomUUID(),
    sourceIntegrationId: integrationId,
    sourceExternalId: createdExternalId,
    title: input.title,
    description: input.description ?? null,
    startTs: start,
    endTs: end,
    allDay: false,
    location: input.location ?? null,
    ownerMemberIds,
    kind: 'calendar',
    metadata: {
      gcalHtmlLink: htmlLink,
      createdVia: 'tool:create_event',
      requestId: ctx.requestId,
    },
    createdAt: now,
    updatedAt: now,
  };

  const db = getDb();
  await db.insert(eventsTable).values(row);

  return rowToEvent(row as EventRow);
}

export const listEventsTool: ToolDefinition<ListEventsInput, CalendarEvent[]> = {
  name: 'list_events',
  description:
    'List family calendar events from the local cache between an optional `from` and `to` timestamp. Optionally filter by `member_id`. Defaults to the next 7 days.',
  kind: 'read',
  requiresConfirmation: false,
  inputSchema: listEventsInput,
  handler: async (input, ctx) => handleListEvents(listEventsInput.parse(input), ctx),
};

export const createEventTool: ToolDefinition<CreateEventInput, CalendarEvent> = {
  name: 'create_event',
  description:
    'Create a new event on the family Google Calendar. Requires confirmation. Provide an ISO `start_iso`/`end_iso` window and a `title`; `member_ids`, `location`, and `description` are optional.',
  kind: 'write',
  requiresConfirmation: true,
  inputSchema: createEventInput,
  handler: async (input, ctx) => handleCreateEvent(createEventInput.parse(input), ctx),
};

const updateEventInput = z
  .object({
    id: z.string().min(1, 'event ID is required'),
    title: z.string().optional(),
    start_iso: isoDate.optional(),
    end_iso: isoDate.optional(),
    member_ids: z.array(z.string()).optional(),
    location: z.string().optional(),
    description: z.string().optional(),
  })
  .strict();

export type UpdateEventInput = z.infer<typeof updateEventInput>;

const deleteEventInput = z
  .object({
    id: z.string().min(1, 'event ID is required'),
  })
  .strict();

export type DeleteEventInput = z.infer<typeof deleteEventInput>;

async function handleUpdateEvent(
  input: UpdateEventInput,
  _ctx: ToolContext,
): Promise<CalendarEvent> {
  const db = getDb();
  const rows = await db
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.id, input.id));
  const event = rows[0];
  if (!event) {
    throw new Error(`Event not found: ${input.id}`);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  let finalStart = event.startTs;
  let finalEnd = event.endTs;

  if (clientId && clientSecret) {
    const client = await getAuthorizedClient(event.sourceIntegrationId);
    const calendar = google.calendar({ version: 'v3', auth: client });

    // Fetch the existing event from Google Calendar
    const gcalResp = await calendar.events.get({
      calendarId: 'primary',
      eventId: event.sourceExternalId,
    });

    const gcalEvent = gcalResp.data;

    // Merge changes
    const requestBody = { ...gcalEvent };

    if (input.title !== undefined) {
      requestBody.summary = input.title;
    }
    if (input.description !== undefined) {
      requestBody.description = input.description;
    }
    if (input.location !== undefined) {
      requestBody.location = input.location;
    }

    if (input.start_iso !== undefined) {
      const start = new Date(input.start_iso);
      if (Number.isNaN(start.getTime())) {
        throw new Error('start_iso must be a valid ISO timestamp');
      }
      requestBody.start = { dateTime: start.toISOString() };
    }
    if (input.end_iso !== undefined) {
      const end = new Date(input.end_iso);
      if (Number.isNaN(end.getTime())) {
        throw new Error('end_iso must be a valid ISO timestamp');
      }
      requestBody.end = { dateTime: end.toISOString() };
    }

    // Validate start/end times if both are present
    const calculatedStart = requestBody.start?.dateTime ? new Date(requestBody.start.dateTime) : null;
    const calculatedEnd = requestBody.end?.dateTime ? new Date(requestBody.end.dateTime) : null;
    if (calculatedStart && calculatedEnd && calculatedEnd.getTime() < calculatedStart.getTime()) {
      throw new Error('End time must be greater than or equal to start time');
    }

    // Update in Google Calendar
    await calendar.events.update({
      calendarId: 'primary',
      eventId: event.sourceExternalId,
      requestBody,
    });

    finalStart = calculatedStart ?? event.startTs;
    finalEnd = calculatedEnd ?? event.endTs;
  } else {
    logger.warn('google_calendar:tools GOOGLE_CLIENT_ID/SECRET not configured. Running update in MOCK mode.');
    if (input.start_iso !== undefined) {
      finalStart = new Date(input.start_iso);
    }
    if (input.end_iso !== undefined) {
      finalEnd = new Date(input.end_iso);
    }
  }

  // Update in local DB
  const now = new Date();
  await db
    .update(eventsTable)
    .set({
      title: input.title !== undefined ? input.title : event.title,
      description: input.description !== undefined ? input.description : event.description,
      location: input.location !== undefined ? input.location : event.location,
      startTs: finalStart,
      endTs: finalEnd,
      ownerMemberIds: input.member_ids !== undefined ? input.member_ids : event.ownerMemberIds,
      updatedAt: now,
    })
    .where(eq(eventsTable.id, event.id));

  // Retrieve and return updated event
  const updatedRows = await db
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.id, event.id));
  return rowToEvent(updatedRows[0]!);
}

async function handleDeleteEvent(
  input: DeleteEventInput,
  _ctx: ToolContext,
): Promise<{ success: boolean }> {
  const db = getDb();
  const rows = await db
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.id, input.id));
  const event = rows[0];
  if (!event) {
    throw new Error(`Event not found: ${input.id}`);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (clientId && clientSecret) {
    const client = await getAuthorizedClient(event.sourceIntegrationId);
    const calendar = google.calendar({ version: 'v3', auth: client });

    // Delete from Google Calendar
    await calendar.events.delete({
      calendarId: 'primary',
      eventId: event.sourceExternalId,
    });
  } else {
    logger.warn('google_calendar:tools GOOGLE_CLIENT_ID/SECRET not configured. Running delete in MOCK mode.');
  }

  // Delete from local SQLite database
  await db
    .delete(eventsTable)
    .where(eq(eventsTable.id, event.id));

  return { success: true };
}

export const updateEventTool: ToolDefinition<UpdateEventInput, CalendarEvent> = {
  name: 'update_event',
  description:
    'Update an existing event on the family Google Calendar and the local database. Requires confirmation.',
  kind: 'write',
  requiresConfirmation: true,
  inputSchema: updateEventInput,
  handler: async (input, ctx) => handleUpdateEvent(updateEventInput.parse(input), ctx),
};

export const deleteEventTool: ToolDefinition<DeleteEventInput, { success: boolean }> = {
  name: 'delete_event',
  description:
    'Delete/cancel an event from the family Google Calendar and the local database. Requires confirmation.',
  kind: 'write',
  requiresConfirmation: true,
  inputSchema: deleteEventInput,
  handler: async (input, ctx) => handleDeleteEvent(deleteEventInput.parse(input), ctx),
};

/**
 * Register Calendar-side tools with the global registry.
 */
export function registerCalendarTools(): void {
  toolRegistry.register(createEventTool as unknown as ToolDefinition);
  toolRegistry.register(updateEventTool as unknown as ToolDefinition);
  toolRegistry.register(deleteEventTool as unknown as ToolDefinition);
}
