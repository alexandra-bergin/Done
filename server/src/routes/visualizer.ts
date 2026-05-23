import { Router, type Request, type Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { requirePassphrase } from '../auth/passphrase.js';
import { getDb } from '../db/client.js';
import {
  integrations as integrationsTable,
  emailMessages as emailMessagesTable,
  chatTurns as chatTurnsTable,
  chatSessions as chatSessionsTable,
  familyMembers as familyMembersTable,
  memberChannels as memberChannelsTable
} from '../db/schema.js';
import { dispatch } from '../chat/dispatcher.js';
import type { ChatTurn } from '@family-center/shared';

const router: Router = Router();

// Auth secret helper
function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET ?? process.env.HOUSEHOLD_PASSPHRASE;
  if (!secret) {
    throw new Error('SESSION_SECRET (or HOUSEHOLD_PASSPHRASE fallback) must be set');
  }
  return secret;
}

// Gated by passphrase
router.use((req, res, next) => {
  let secret: string;
  try {
    secret = getSessionSecret();
  } catch (err) {
    res.status(500).json({ error: 'auth_misconfigured' });
    return;
  }
  return requirePassphrase(secret)(req, res, next);
});

// 1. GET /api/visualizer/integrations
router.get('/api/visualizer/integrations', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const rows = await db.select().from(integrationsTable);
    res.json({ ok: true, integrations: rows });
  } catch (err) {
    res.status(500).json({ error: 'db_failed', message: String(err) });
  }
});

// 2. GET /api/visualizer/emails
router.get('/api/visualizer/emails', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(emailMessagesTable)
      .orderBy(desc(emailMessagesTable.receivedAt))
      .limit(50);
    res.json({ ok: true, emails: rows });
  } catch (err) {
    res.status(500).json({ error: 'db_failed', message: String(err) });
  }
});

// 3. GET /api/visualizer/chat-logs
router.get('/api/visualizer/chat-logs', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const turns = await db
      .select()
      .from(chatTurnsTable)
      .orderBy(desc(chatTurnsTable.createdAt))
      .limit(100);
    const sessions = await db
      .select()
      .from(chatSessionsTable)
      .orderBy(desc(chatSessionsTable.lastTurnAt))
      .limit(20);
    const members = await db.select().from(familyMembersTable);
    const channelsList = await db.select().from(memberChannelsTable);
    res.json({ ok: true, turns, sessions, members, channels: channelsList });
  } catch (err) {
    res.status(500).json({ error: 'db_failed', message: String(err) });
  }
});

// 4. POST /api/visualizer/simulate-sms
router.post('/api/visualizer/simulate-sms', async (req: Request, res: Response) => {
  const { fromPhone, text } = req.body;
  if (!fromPhone || !text) {
    res.status(400).json({ error: 'missing_params', message: 'fromPhone and text are required' });
    return;
  }

  const turn: ChatTurn = {
    channel: 'sms',
    channelMessageId: `sim_${Date.now()}`,
    fromExternalId: fromPhone,
    familyMemberId: null, // dispatcher will resolve it
    text,
    receivedAt: new Date()
  };

  try {
    // Run dispatcher (this will run the agent and persist response in chat_turns)
    await dispatch(turn);

    // Fetch the latest assistant response turn for this session
    const db = getDb();
    const sessionRows = await db
      .select({ id: chatSessionsTable.id })
      .from(chatSessionsTable)
      .where(and(eq(chatSessionsTable.channel, 'sms'), eq(chatSessionsTable.externalId, fromPhone)))
      .limit(1);

    const session = sessionRows[0];
    const replies: string[] = [];
    if (session) {
      const turnRows = await db
        .select({ text: chatTurnsTable.text })
        .from(chatTurnsTable)
        .where(and(eq(chatTurnsTable.sessionId, session.id), eq(chatTurnsTable.role, 'assistant')))
        .orderBy(desc(chatTurnsTable.createdAt))
        .limit(1);
      
      if (turnRows[0]?.text) {
        replies.push(turnRows[0].text);
      }
    }

    res.json({
      ok: true,
      replies
    });
  } catch (err) {
    res.status(500).json({ error: 'simulation_failed', message: String(err) });
  }
});

// 5. POST /api/visualizer/members (Create and seed visualizer member)
router.post('/api/visualizer/members', async (req: Request, res: Response) => {
  const { name, role, phone, telegramId } = req.body;
  if (!name || !role) {
    res.status(400).json({ error: 'missing_params', message: 'name and role are required' });
    return;
  }

  const db = getDb();
  const memberId = `member_${randomUUID().slice(0, 8)}`;
  const now = new Date();

  try {
    await db.insert(familyMembersTable).values({
      id: memberId,
      name,
      role,
      color: role === 'parent' ? '#c4621d' : '#d68aa3',
      createdAt: now
    });

    if (phone) {
      await db.insert(memberChannelsTable).values({
        id: `chan_${randomUUID().slice(0, 8)}`,
        familyMemberId: memberId,
        channel: 'sms',
        externalId: phone,
        displayName: `${name}'s SMS`,
        allowlistedAt: now
      });
    }

    if (telegramId) {
      await db.insert(memberChannelsTable).values({
        id: `chan_${randomUUID().slice(0, 8)}`,
        familyMemberId: memberId,
        channel: 'telegram',
        externalId: telegramId,
        displayName: `${name}'s Telegram`,
        allowlistedAt: now
      });
    }

    res.json({ ok: true, memberId });
  } catch (err) {
    res.status(500).json({ error: 'db_failed', message: String(err) });
  }
});

export default router;
