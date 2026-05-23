import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { pendingConfirmations } from '../db/schema.js';

/**
 * Pending-confirmation persistence + YES detection.
 *
 * When the chat agent emits a write tool that has `requiresConfirmation: true`,
 * we stash the pending tool call in `pending_confirmations` and tell the user
 * to reply YES. On the next inbound message we look up the row by session,
 * and if the user said YES we execute it (the dispatcher does this).
 *
 * Invariants:
 *   - At most one pending confirmation per session at any time. Creating a
 *     new one replaces (deletes) the prior pending row.
 *   - Expired rows are filtered out at read time and reaped lazily.
 */

const DEFAULT_TTL_MINUTES = 5;

export function defaultTtlMs(): number {
  const raw = process.env.CHAT_CONFIRMATION_TTL_MINUTES;
  const minutes = raw ? Number(raw) : DEFAULT_TTL_MINUTES;
  const safe = Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_TTL_MINUTES;
  return Math.floor(safe * 60 * 1000);
}

export interface PendingConfirmationRow {
  id: string;
  sessionId: string;
  toolName: string;
  toolInput: Record<string, unknown>;
  expiresAt: Date;
  createdAt: Date;
}

/**
 * Insert a fresh pending confirmation for the session. Any prior unresolved
 * row for the same session is deleted first to keep the "single pending per
 * session" invariant.
 */
export async function create(
  sessionId: string,
  toolName: string,
  toolInput: Record<string, unknown>,
  ttlMs: number = defaultTtlMs(),
): Promise<PendingConfirmationRow> {
  const db = getDb();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);

  await db.delete(pendingConfirmations).where(eq(pendingConfirmations.sessionId, sessionId));

  const row = {
    id: randomUUID(),
    sessionId,
    toolName,
    toolInput,
    expiresAt,
    createdAt: now,
  };
  await db.insert(pendingConfirmations).values(row);
  return row;
}

/**
 * Return the most recent unexpired pending confirmation for this session,
 * if any. Older expired rows are not surfaced (and not reaped here — the
 * delete-on-create path is the primary cleanup vector).
 */
export async function findActive(sessionId: string): Promise<PendingConfirmationRow | null> {
  const db = getDb();
  const now = new Date();
  const rows = await db
    .select()
    .from(pendingConfirmations)
    .where(
      and(
        eq(pendingConfirmations.sessionId, sessionId),
        gt(pendingConfirmations.expiresAt, now),
      ),
    )
    .orderBy(desc(pendingConfirmations.createdAt))
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    sessionId: row.sessionId,
    toolName: row.toolName,
    toolInput: row.toolInput,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

/**
 * Delete a pending confirmation by id. Used after the user accepts (we
 * executed the tool) OR rejects (we abort and fall through to fresh agent).
 */
export async function consume(id: string): Promise<void> {
  const db = getDb();
  await db.delete(pendingConfirmations).where(eq(pendingConfirmations.id, id));
}

const YES_PATTERN = /^\s*y(es|ep)?\s*\.?\s*$/i;
const CONFIRM_PATTERN = /^\s*confirm\s*\.?\s*$/i;

/**
 * True if the user reply is one of the canonical confirmation strings.
 * Intentionally narrow: random affirmations like "sure" or "ok" do NOT count
 * — write actions need an explicit YES/Y/CONFIRM.
 */
export function isYes(text: string): boolean {
  if (!text) return false;
  return YES_PATTERN.test(text) || CONFIRM_PATTERN.test(text);
}
