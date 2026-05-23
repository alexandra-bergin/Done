import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { and, eq, ne } from 'drizzle-orm';
import { requirePassphrase } from '../auth/passphrase.js';
import { getDb } from '../db/client.js';
import { familyMembers, memberChannels } from '../db/schema.js';

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET ?? process.env.HOUSEHOLD_PASSPHRASE;
  if (!secret) {
    throw new Error(
      'SESSION_SECRET (or HOUSEHOLD_PASSPHRASE fallback) must be set to verify sessions',
    );
  }
  return secret;
}

const router: Router = Router();

// Auth middleware applied to every settings route.
router.use((req, res, next) => {
  let secret: string;
  try {
    secret = getSessionSecret();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'auth_misconfigured', message });
    return;
  }
  return requirePassphrase(secret)(req, res, next);
});

/**
 * GET /api/settings/channels
 *
 * Lists all member channels in the allowlist, joined with family member names.
 */
router.get('/api/settings/channels', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const rows = await db
      .select({
        id: memberChannels.id,
        familyMemberId: memberChannels.familyMemberId,
        channel: memberChannels.channel,
        externalId: memberChannels.externalId,
        displayName: memberChannels.displayName,
        allowlistedAt: memberChannels.allowlistedAt,
        allowlistedBy: memberChannels.allowlistedBy,
        revokedAt: memberChannels.revokedAt,
        familyMemberName: familyMembers.name,
      })
      .from(memberChannels)
      .leftJoin(familyMembers, eq(memberChannels.familyMemberId, familyMembers.id));

    res.json({ ok: true, channels: rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'settings_channels_failed', message });
  }
});

/**
 * GET /api/settings/members
 *
 * Helper endpoint to list all family members so the settings UI can map channels to them.
 */
router.get('/api/settings/members', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const rows = await db.select().from(familyMembers);
    res.json({ ok: true, members: rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'settings_members_failed', message });
  }
});

/**
 * POST /api/settings/channels
 *
 * Adds a new channel mapping to the allowlist.
 */
router.post('/api/settings/channels', async (req: Request, res: Response) => {
  try {
    const { familyMemberId, channel, externalId, displayName, allowlistedBy } = req.body;

    if (!familyMemberId || !channel || !externalId) {
      res.status(400).json({
        error: 'missing_fields',
        message: 'familyMemberId, channel, and externalId are required',
      });
      return;
    }

    if (!['telegram', 'sms', 'whatsapp'].includes(channel)) {
      res.status(400).json({
        error: 'invalid_channel',
        message: 'channel must be telegram, sms, or whatsapp',
      });
      return;
    }

    const db = getDb();
    
    // Verify family member exists
    const memberRows = await db
      .select()
      .from(familyMembers)
      .where(eq(familyMembers.id, familyMemberId))
      .limit(1);

    if (memberRows.length === 0) {
      res.status(400).json({
        error: 'invalid_member',
        message: `family member with ID ${familyMemberId} does not exist`,
      });
      return;
    }

    // Verify channel / externalId uniqueness
    const existing = await db
      .select()
      .from(memberChannels)
      .where(
        and(
          eq(memberChannels.channel, channel),
          eq(memberChannels.externalId, externalId),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      res.status(400).json({
        error: 'already_exists',
        message: `Channel ${channel} with external ID ${externalId} is already allowlisted`,
      });
      return;
    }

    const newId = randomUUID();
    const newRow = {
      id: newId,
      familyMemberId,
      channel: channel as 'telegram' | 'sms' | 'whatsapp',
      externalId,
      displayName: displayName || null,
      allowlistedAt: new Date(),
      allowlistedBy: allowlistedBy || null,
      revokedAt: null,
    };

    await db.insert(memberChannels).values(newRow);

    res.status(201).json({
      ok: true,
      channel: newRow,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'create_channel_failed', message });
  }
});

/**
 * PUT /api/settings/channels/:id
 *
 * Updates an existing channel mapping.
 */
router.put('/api/settings/channels/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    if (typeof id !== 'string') {
      res.status(400).json({ error: 'invalid_id', message: 'ID parameter must be a string' });
      return;
    }
    const { familyMemberId, channel, externalId, displayName, allowlistedBy, revokedAt } = req.body;

    const db = getDb();
    const currentRows = await db
      .select()
      .from(memberChannels)
      .where(eq(memberChannels.id, id))
      .limit(1);

    const current = currentRows[0];
    if (!current) {
      res.status(404).json({ error: 'not_found', message: 'Channel not found' });
      return;
    }
    const updatePayload: Partial<typeof memberChannels.$inferInsert> = {};

    if (familyMemberId !== undefined) {
      const memberRows = await db
        .select()
        .from(familyMembers)
        .where(eq(familyMembers.id, familyMemberId))
        .limit(1);

      if (memberRows.length === 0) {
        res.status(400).json({
          error: 'invalid_member',
          message: `family member with ID ${familyMemberId} does not exist`,
        });
        return;
      }
      updatePayload.familyMemberId = familyMemberId;
    }

    if (channel !== undefined) {
      if (!['telegram', 'sms', 'whatsapp'].includes(channel)) {
        res.status(400).json({
          error: 'invalid_channel',
          message: 'channel must be telegram, sms, or whatsapp',
        });
        return;
      }
      updatePayload.channel = channel as 'telegram' | 'sms' | 'whatsapp';
    }

    if (externalId !== undefined) {
      updatePayload.externalId = externalId;
    }

    if (displayName !== undefined) {
      updatePayload.displayName = displayName || null;
    }

    if (allowlistedBy !== undefined) {
      updatePayload.allowlistedBy = allowlistedBy || null;
    }

    if (revokedAt !== undefined) {
      updatePayload.revokedAt = revokedAt ? new Date(revokedAt) : null;
    }

    // Uniqueness check if channel or externalId is changing
    const finalChannel = channel !== undefined ? channel : current.channel;
    const finalExternalId = externalId !== undefined ? externalId : current.externalId;
    if (finalChannel !== current.channel || finalExternalId !== current.externalId) {
      const existing = await db
        .select()
        .from(memberChannels)
        .where(
          and(
            eq(memberChannels.channel, finalChannel),
            eq(memberChannels.externalId, finalExternalId),
            ne(memberChannels.id, id),
          ),
        )
        .limit(1);

      if (existing.length > 0) {
        res.status(400).json({
          error: 'already_exists',
          message: `Channel ${finalChannel} with external ID ${finalExternalId} is already allowlisted on another record`,
        });
        return;
      }
    }

    if (Object.keys(updatePayload).length > 0) {
      await db
        .update(memberChannels)
        .set(updatePayload)
        .where(eq(memberChannels.id, id));
    }

    // Fetch and return the updated row
    const updatedRows = await db
      .select()
      .from(memberChannels)
      .where(eq(memberChannels.id, id))
      .limit(1);

    res.json({
      ok: true,
      channel: updatedRows[0],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'update_channel_failed', message });
  }
});

/**
 * DELETE /api/settings/channels/:id
 *
 * Hard deletes a channel mapping from the allowlist.
 */
router.delete('/api/settings/channels/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    if (typeof id !== 'string') {
      res.status(400).json({ error: 'invalid_id', message: 'ID parameter must be a string' });
      return;
    }
    const db = getDb();
    const currentRows = await db
      .select()
      .from(memberChannels)
      .where(eq(memberChannels.id, id))
      .limit(1);

    if (currentRows.length === 0) {
      res.status(404).json({ error: 'not_found', message: 'Channel not found' });
      return;
    }

    await db.delete(memberChannels).where(eq(memberChannels.id, id));

    res.json({ ok: true, message: 'Channel deleted successfully' });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'delete_channel_failed', message });
  }
});

export default router;
