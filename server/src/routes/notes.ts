import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { eq, desc, and, sql } from 'drizzle-orm';
import { requirePassphrase } from '../auth/passphrase.js';
import { getDb } from '../db/client.js';
import { notes, familyMembers, alerts } from '../db/schema.js';
import { logger } from '../lib/logger.js';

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

// Auth middleware applied to all notes routes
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
 * GET /api/notes
 * List all notes, joined with author information
 */
router.get('/', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const rows = await db
      .select({
        id: notes.id,
        authorId: notes.authorId,
        authorName: familyMembers.name,
        authorColor: familyMembers.color,
        title: notes.title,
        content: notes.content,
        taggedMemberIds: notes.taggedMemberIds,
        createdAt: notes.createdAt,
        updatedAt: notes.updatedAt,
      })
      .from(notes)
      .leftJoin(familyMembers, eq(notes.authorId, familyMembers.id))
      .orderBy(desc(notes.createdAt));

    res.json({ ok: true, notes: rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err: message }, 'GET /api/notes failed');
    res.status(500).json({ error: 'get_notes_failed', message });
  }
});

/**
 * POST /api/notes
 * Create a new note and generate tag notifications
 */
router.post('/', async (req: Request, res: Response) => {
  try {
    const { authorId, title, content, taggedMemberIds } = req.body;

    if (!authorId || !title || !content) {
      res.status(400).json({
        error: 'missing_fields',
        message: 'authorId, title, and content are required',
      });
      return;
    }

    const db = getDb();

    // Verify author exists
    const authorRow = await db
      .select()
      .from(familyMembers)
      .where(eq(familyMembers.id, authorId))
      .limit(1);

    const author = authorRow[0];
    if (!author) {
      res.status(400).json({
        error: 'invalid_author',
        message: `family member with ID ${authorId} does not exist`,
      });
      return;
    }

    const authorName = author.name;
    const noteId = randomUUID();
    const tagged = Array.isArray(taggedMemberIds) ? taggedMemberIds : [];

    const newNote = {
      id: noteId,
      authorId,
      title,
      content,
      taggedMemberIds: tagged,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Insert Note
    await db.insert(notes).values(newNote);

    // Insert tag alerts/notifications for each tagged family member
    for (const taggedId of tagged) {
      const alertId = randomUUID();
      await db.insert(alerts).values({
        id: alertId,
        kind: 'note_tag',
        severity: 'info',
        title: 'Tagged in a Note',
        body: `${authorName} tagged you in note: "${title}"`,
        affectedMemberIds: [taggedId],
        payload: { noteId },
        createdAt: new Date(),
      });
    }

    res.status(201).json({ ok: true, note: newNote });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err: message }, 'POST /api/notes failed');
    res.status(500).json({ error: 'create_note_failed', message });
  }
});

/**
 * DELETE /api/notes/:id
 * Delete a note and its associated tag notification alerts
 */
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    if (typeof id !== 'string') {
      res.status(400).json({ error: 'invalid_id', message: 'ID parameter must be a string' });
      return;
    }

    const db = getDb();

    // Verify note exists
    const existing = await db.select().from(notes).where(eq(notes.id, id)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'not_found', message: 'Note not found' });
      return;
    }

    // Delete associated alerts first
    await db.delete(alerts).where(
      and(
        eq(alerts.kind, 'note_tag'),
        sql`json_extract(${alerts.payload}, '$.noteId') = ${id}`
      )
    );

    // Delete note
    await db.delete(notes).where(eq(notes.id, id));

    res.json({ ok: true, message: 'Note and associated alerts deleted successfully' });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err: message }, 'DELETE /api/notes failed');
    res.status(500).json({ error: 'delete_note_failed', message });
  }
});

export default router;
