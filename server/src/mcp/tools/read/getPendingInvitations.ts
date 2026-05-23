import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Invitation, ToolDefinition } from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import { familyMembers, invitations } from '../../../db/schema.js';

/**
 * `get_pending_invitations` — returns every invitation row whose `rsvpStatus`
 * is still 'pending', joined with the kid's display name (when known) for
 * easy rendering in chat replies and the inbox view.
 */

const inputSchema = z.object({}).strict();

export type GetPendingInvitationsInput = z.infer<typeof inputSchema>;

export interface PendingInvitation extends Invitation {
  partyForKidName: string | null;
}

export type GetPendingInvitationsOutput = PendingInvitation[];

async function handler(_input: GetPendingInvitationsInput): Promise<GetPendingInvitationsOutput> {
  const db = getDb();
  const rows = await db
    .select({
      invitation: invitations,
      kidName: familyMembers.name,
    })
    .from(invitations)
    .leftJoin(familyMembers, eq(invitations.partyForKidId, familyMembers.id))
    .where(eq(invitations.rsvpStatus, 'pending'))
    .orderBy(asc(invitations.eventTs));

  return rows.map((r) => ({
    id: r.invitation.id,
    inboxItemId: r.invitation.inboxItemId,
    host: r.invitation.host,
    partyForKidId: r.invitation.partyForKidId,
    eventTs: r.invitation.eventTs,
    location: r.invitation.location,
    rsvpUrl: r.invitation.rsvpUrl,
    rsvpStatus: r.invitation.rsvpStatus,
    metadata: r.invitation.metadata,
    createdAt: r.invitation.createdAt,
    partyForKidName: r.kidName ?? null,
  }));
}

export const getPendingInvitationsTool: ToolDefinition<
  GetPendingInvitationsInput,
  GetPendingInvitationsOutput
> = {
  name: 'get_pending_invitations',
  description:
    'List all invitations with rsvpStatus = "pending", ordered by event date. Each row includes the partyForKidName when the kid is known.',
  kind: 'read',
  requiresConfirmation: false,
  inputSchema,
  handler,
};
