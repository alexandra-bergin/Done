import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { ToolContext, ToolDefinition } from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import { invitations } from '../../../db/schema.js';

/**
 * `rsvp_event` — set the RSVP status on a parsed invitation.
 *
 * Wave 1 only updates the local `invitations.rsvpStatus`. Wave 2 will hit the
 * actual `rsvp_url` (EVite, Paperless Post, SignupGenius) before mutating the
 * local row, so the upstream and local state stay in sync.
 *
 * Requires confirmation — RSVPs go to other families.
 */

export const rsvpEventInputSchema = z
  .object({
    invitation_id: z
      .string()
      .min(1)
      .describe('Local id of the invitation row (from `get_pending_invitations`).'),
    response: z
      .enum(['yes', 'no', 'maybe'])
      .describe('RSVP response.'),
    child_member_id: z
      .string()
      .optional()
      .describe('Optional family member the RSVP is being sent on behalf of.'),
  })
  .strict();

export type RsvpEventInput = z.infer<typeof rsvpEventInputSchema>;

export interface RsvpEventOutput {
  id: string;
  rsvpStatus: 'pending' | 'yes' | 'no' | 'maybe';
  partyForKidId: string | null;
  host: string | null;
  eventTs: string | null;
}

async function handleRsvpEvent(
  input: RsvpEventInput,
  _ctx: ToolContext,
): Promise<RsvpEventOutput> {
  const parsed = rsvpEventInputSchema.parse(input);
  const db = getDb();

  const existing = await db
    .select()
    .from(invitations)
    .where(eq(invitations.id, parsed.invitation_id))
    .limit(1);
  const row = existing[0];
  if (!row) {
    throw new Error(`invitation_id ${parsed.invitation_id} not found`);
  }

  await db
    .update(invitations)
    .set({ rsvpStatus: parsed.response })
    .where(eq(invitations.id, parsed.invitation_id));

  const refreshed = await db
    .select()
    .from(invitations)
    .where(eq(invitations.id, parsed.invitation_id))
    .limit(1);
  const persisted = refreshed[0] ?? row;

  return {
    id: persisted.id,
    rsvpStatus: persisted.rsvpStatus,
    partyForKidId: persisted.partyForKidId,
    host: persisted.host,
    eventTs: persisted.eventTs ? persisted.eventTs.toISOString() : null,
  };
}

export const rsvpEventTool: ToolDefinition<RsvpEventInput, RsvpEventOutput> = {
  name: 'rsvp_event',
  description:
    "Set the RSVP status (yes/no/maybe) on a parsed invitation. Identify the invitation by its local `invitation_id`. Optionally specify which child the RSVP is on behalf of. Requires confirmation.",
  kind: 'write',
  requiresConfirmation: true,
  inputSchema: rsvpEventInputSchema,
  handler: handleRsvpEvent,
};
