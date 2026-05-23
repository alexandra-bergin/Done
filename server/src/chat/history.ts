import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import type {
  ChatRole,
  ChatSession,
  ChatTurn,
  ChatTurnRecord,
  ChannelId,
} from '@family-center/shared';
import { getDb } from '../db/client.js';
import { chatSessions, chatTurns } from '../db/schema.js';
import { getRedis } from './redis.js';

/**
 * Chat session + turn persistence.
 *
 * We keep TWO copies of the rolling history:
 *
 *   - SQLite `chat_turns`  — durable record of every turn, used for audit,
 *                            cost dashboards, debugging, and as the cold-load
 *                            source if Redis is empty.
 *   - Redis list `chat:session:{sessionId}` — last-N rolling window the chat
 *                            agent reads on every request. TTL keeps it small.
 *
 * On each persist we LPUSH/RPUSH the JSON-encoded turn, then LTRIM to N, then
 * EXPIRE to extend the TTL.
 */

const DEFAULT_TURN_LIMIT = 6;
const DEFAULT_TTL_MINUTES = 30;

function readTurnLimit(): number {
  const raw = process.env.CHAT_HISTORY_TURN_LIMIT;
  const n = raw ? Number(raw) : DEFAULT_TURN_LIMIT;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_TURN_LIMIT;
}

function readTtlSeconds(): number {
  const raw = process.env.CHAT_HISTORY_TTL_MINUTES;
  const minutes = raw ? Number(raw) : DEFAULT_TTL_MINUTES;
  const safe = Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_TTL_MINUTES;
  return Math.floor(safe * 60);
}

function redisKey(sessionId: string): string {
  return `chat:session:${sessionId}`;
}

/**
 * Locate (or create) the chat_session row for an inbound turn. Sessions are
 * keyed on `(channel, externalId)` and persist for the lifetime of that
 * relationship; we don't rotate them per request.
 *
 * If `turn.familyMemberId` is set and the existing session row has a null
 * `familyMemberId`, we patch it — this happens when the dispatcher resolves
 * the allowlist after the channel adapter created the turn.
 */
export async function ensureSession(turn: ChatTurn): Promise<ChatSession> {
  const db = getDb();
  const now = new Date();

  const existing = await db
    .select()
    .from(chatSessions)
    .where(
      and(
        eq(chatSessions.channel, turn.channel),
        eq(chatSessions.externalId, turn.fromExternalId),
      ),
    )
    .limit(1);

  if (existing[0]) {
    const session = existing[0];
    // Patch the resolved member id if we now know it and the row didn't.
    if (turn.familyMemberId && !session.familyMemberId) {
      await db
        .update(chatSessions)
        .set({ familyMemberId: turn.familyMemberId, lastTurnAt: now })
        .where(eq(chatSessions.id, session.id));
      return {
        id: session.id,
        channel: session.channel as ChannelId,
        externalId: session.externalId,
        familyMemberId: turn.familyMemberId,
        startedAt: session.startedAt,
        lastTurnAt: now,
      };
    }
    await db
      .update(chatSessions)
      .set({ lastTurnAt: now })
      .where(eq(chatSessions.id, session.id));
    return {
      id: session.id,
      channel: session.channel as ChannelId,
      externalId: session.externalId,
      familyMemberId: session.familyMemberId,
      startedAt: session.startedAt,
      lastTurnAt: now,
    };
  }

  const row = {
    id: randomUUID(),
    channel: turn.channel,
    externalId: turn.fromExternalId,
    familyMemberId: turn.familyMemberId,
    startedAt: now,
    lastTurnAt: now,
  };
  await db.insert(chatSessions).values(row);
  return {
    id: row.id,
    channel: row.channel,
    externalId: row.externalId,
    familyMemberId: row.familyMemberId,
    startedAt: row.startedAt,
    lastTurnAt: row.lastTurnAt,
  };
}

const VALID_ROLES: ReadonlySet<ChatRole> = new Set<ChatRole>(['user', 'assistant', 'tool']);

/**
 * Hydrate a JSON-decoded record from Redis or DB. JSON dates come back as
 * strings — re-wrap them as `Date` to satisfy `ChatTurnRecord`.
 */
function reviveRecord(raw: unknown): ChatTurnRecord {
  const r = raw as Record<string, unknown>;
  const role = r['role'];
  if (typeof role !== 'string' || !VALID_ROLES.has(role as ChatRole)) {
    throw new Error(`reviveRecord: invalid role ${JSON.stringify(role)}`);
  }
  return {
    id: String(r['id']),
    sessionId: String(r['sessionId']),
    role: role as ChatRole,
    text: (r['text'] as string | null) ?? null,
    toolCalls: (r['toolCalls'] as unknown[] | null) ?? null,
    toolResults: (r['toolResults'] as unknown[] | null) ?? null,
    channelMessageId: (r['channelMessageId'] as string | null) ?? null,
    createdAt: new Date(String(r['createdAt'])),
    latencyMs: (r['latencyMs'] as number | null) ?? null,
    inputTokens: (r['inputTokens'] as number | null) ?? null,
    outputTokens: (r['outputTokens'] as number | null) ?? null,
  };
}

/**
 * Load the most recent turns for a session. Redis is the fast path; the
 * SQLite fallback handles cold sessions / TTL expiry.
 *
 * Returned in chronological order (oldest first), suitable for replaying
 * straight into a Gemini `contents` array.
 */
export async function load(sessionId: string): Promise<ChatTurnRecord[]> {
  const limit = readTurnLimit();
  const redis = getRedis();
  const key = redisKey(sessionId);

  try {
    const items = await redis.lrange(key, 0, limit - 1);
    if (items.length > 0) {
      // We push newest-first (LPUSH); reverse for chronological order.
      const parsed = items
        .map((s) => {
          try {
            return reviveRecord(JSON.parse(s));
          } catch {
            return null;
          }
        })
        .filter((x): x is ChatTurnRecord => x !== null);
      return parsed.reverse();
    }
  } catch (err) {
    process.stderr.write(
      `[chat:history] redis lrange failed, falling back to DB: ${err instanceof Error ? err.message : String(err)}\n`,
    );
  }

  // Cold path — pull from SQLite. Order by createdAt ASC so the caller can
  // append directly without reversing.
  const db = getDb();
  const rows = await db
    .select()
    .from(chatTurns)
    .where(eq(chatTurns.sessionId, sessionId))
    .orderBy(desc(chatTurns.createdAt))
    .limit(limit);

  const records: ChatTurnRecord[] = rows
    .map((r) => ({
      id: r.id,
      sessionId: r.sessionId,
      role: r.role as ChatRole,
      text: r.text,
      toolCalls: r.toolCalls,
      toolResults: r.toolResults,
      channelMessageId: r.channelMessageId,
      createdAt: r.createdAt,
      latencyMs: r.latencyMs,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
    }))
    .reverse();

  // Re-seed Redis lazily so the next request hits the fast path.
  if (records.length > 0) {
    try {
      const pipeline = redis.multi();
      // Push newest-first to match the write path; records[] is currently
      // oldest-first, so iterate in order.
      for (const rec of records) {
        pipeline.lpush(key, JSON.stringify(rec));
      }
      pipeline.ltrim(key, 0, limit - 1);
      pipeline.expire(key, readTtlSeconds());
      await pipeline.exec();
    } catch {
      // Best-effort cache fill; ignore failures.
    }
  }
  return records;
}

interface PersistOptions {
  text: string | null;
  role: ChatRole;
  toolCalls?: unknown[] | null;
  toolResults?: unknown[] | null;
  channelMessageId?: string | null;
  latencyMs?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
}

async function persist(sessionId: string, opts: PersistOptions): Promise<ChatTurnRecord> {
  const db = getDb();
  const record: ChatTurnRecord = {
    id: randomUUID(),
    sessionId,
    role: opts.role,
    text: opts.text,
    toolCalls: opts.toolCalls ?? null,
    toolResults: opts.toolResults ?? null,
    channelMessageId: opts.channelMessageId ?? null,
    createdAt: new Date(),
    latencyMs: opts.latencyMs ?? null,
    inputTokens: opts.inputTokens ?? null,
    outputTokens: opts.outputTokens ?? null,
  };

  await db.insert(chatTurns).values(record);

  const redis = getRedis();
  const key = redisKey(sessionId);
  try {
    const limit = readTurnLimit();
    const pipeline = redis.multi();
    pipeline.lpush(key, JSON.stringify(record));
    pipeline.ltrim(key, 0, limit - 1);
    pipeline.expire(key, readTtlSeconds());
    await pipeline.exec();
  } catch (err) {
    // SQLite is the source of truth; Redis is best-effort.
    process.stderr.write(
      `[chat:history] redis push failed (record persisted to DB): ${err instanceof Error ? err.message : String(err)}\n`,
    );
  }

  return record;
}

export interface UserTurnInput {
  text: string;
  channelMessageId?: string | null;
}

export async function persistUserTurn(
  sessionId: string,
  input: UserTurnInput,
): Promise<ChatTurnRecord> {
  return persist(sessionId, {
    role: 'user',
    text: input.text,
    channelMessageId: input.channelMessageId ?? null,
  });
}

export interface AssistantTurnInput {
  text: string;
  toolCalls?: unknown[] | null;
  toolResults?: unknown[] | null;
  latencyMs?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  channelMessageId?: string | null;
}

export async function persistAssistantTurn(
  sessionId: string,
  input: AssistantTurnInput,
): Promise<ChatTurnRecord> {
  return persist(sessionId, {
    role: 'assistant',
    text: input.text,
    toolCalls: input.toolCalls ?? null,
    toolResults: input.toolResults ?? null,
    channelMessageId: input.channelMessageId ?? null,
    latencyMs: input.latencyMs ?? null,
    inputTokens: input.inputTokens ?? null,
    outputTokens: input.outputTokens ?? null,
  });
}

export interface ToolTurnInput {
  toolCalls: unknown[];
  toolResults: unknown[];
}

/**
 * Persist a synthesized "tool" turn — used when we execute a confirmed
 * pending tool outside the agent's stream loop.
 */
export async function persistToolTurn(
  sessionId: string,
  input: ToolTurnInput,
): Promise<ChatTurnRecord> {
  return persist(sessionId, {
    role: 'tool',
    text: null,
    toolCalls: input.toolCalls,
    toolResults: input.toolResults,
  });
}

/**
 * Convenience accessor used by the digest job and tests.
 * Pulls *all* turns for a session (DB only, ordered chronologically).
 */
export async function loadAllFromDb(sessionId: string): Promise<ChatTurnRecord[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(chatTurns)
    .where(eq(chatTurns.sessionId, sessionId))
    .orderBy(asc(chatTurns.createdAt));
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.sessionId,
    role: r.role as ChatRole,
    text: r.text,
    toolCalls: r.toolCalls,
    toolResults: r.toolResults,
    channelMessageId: r.channelMessageId,
    createdAt: r.createdAt,
    latencyMs: r.latencyMs,
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
  }));
}

