import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { ChatTurn, ToolContext } from '@family-center/shared';
import { adapterRegistry } from '../core/AdapterRegistry.js';
import { getDb } from '../db/client.js';
import { memberChannels } from '../db/schema.js';
import { logger } from '../lib/logger.js';
import { toolRegistry } from '../mcp/tools/registry.js';
import * as confirmations from './confirmations.js';
import * as history from './history.js';
import { check as checkRateLimit, identityFor } from './rateLimit.js';
import { runWithMetrics, humanReadableConfirmation } from '../ai/chatAgent.js';

/**
 * Wave 1 stream 1.7 chat dispatcher.
 *
 * Orchestrates an inbound `ChatTurn` end-to-end:
 *
 *   1. Look up the channel adapter so we can reply on the same wire.
 *   2. Resolve the sender against `member_channels` (allowlist).
 *   3. Apply rate limits.
 *   4. If the user has a pending confirmation, treat the turn as YES/NO.
 *      - YES: execute the staged tool, persist a tool turn, reply with a
 *        short summary, return.
 *      - Anything else: drop the pending row and fall through to a fresh
 *        agent run.
 *   5. Run the chat agent. Stream text back to the channel and persist
 *      both the user turn and the assistant turn.
 *
 * If no channel adapter is registered (e.g. tests, or a request to a not-yet-
 * wired channel), we log and return rather than throw — that keeps the
 * dispatcher friendly to half-wired environments.
 */

export interface DispatchOptions {
  /**
   * Test seam: override the agent factory used to drive the streaming loop.
   * Production callers should leave this undefined.
   */
  agent?: typeof runWithMetrics;
}

export async function dispatch(turn: ChatTurn, options: DispatchOptions = {}): Promise<void> {
  const channel = adapterRegistry.getChannel(turn.channel);
  if (!channel) {
    process.stderr.write(
      `[chat:dispatcher] no channel adapter registered for ${turn.channel}; dropping turn ${turn.channelMessageId}\n`,
    );
    return;
  }

  // Allowlist resolution
  const member = await resolveMember(turn);
  if (!member) {
    process.stderr.write(
      `[chat:dispatcher] unmapped channel attempt: channel=${turn.channel}, externalId=${turn.fromExternalId}\n`,
    );
    await safeSend(
      channel,
      turn.fromExternalId,
      "I don't know who this is. A parent can add you in Settings.",
    );
    return;
  }

  const resolvedTurn: ChatTurn = { ...turn, familyMemberId: member.familyMemberId };

  // Rate limit
  const allowed = await checkRateLimit(identityFor(turn.channel, turn.fromExternalId));
  if (!allowed) {
    await safeSend(
      channel,
      turn.fromExternalId,
      'Rate limit exceeded; please slow down and try again in a few minutes.',
    );
    return;
  }

  const session = await history.ensureSession(resolvedTurn);

  // Pending confirmation? If so, the user's reply is gating a staged write.
  const pending = await confirmations.findActive(session.id);
  if (pending) {
    // Always persist the user turn for confirmation responses so the
    // chat_turns audit log records the YES (or other reply).
    await history.persistUserTurn(session.id, {
      text: resolvedTurn.text,
      channelMessageId: resolvedTurn.channelMessageId,
    });
    if (confirmations.isYes(resolvedTurn.text)) {
      await executePendingConfirmation(channel, session.id, pending, resolvedTurn);
      return;
    }
    // Not YES — drop the pending row and fall through. The original confirmed
    // tool call is abandoned; the agent will re-evaluate with the new turn.
    await confirmations.consume(pending.id);
  }

  // Load history BEFORE persisting the current user turn so the agent
  // doesn't see its own input twice (the new user message is passed
  // separately as `turn`). For YES-resolution we already persisted above.
  const priorHistory = await history.load(session.id);
  if (!pending) {
    await history.persistUserTurn(session.id, {
      text: resolvedTurn.text,
      channelMessageId: resolvedTurn.channelMessageId,
    });
  }

  // Run the agent. Stream chunks accumulate; we send a single message per
  // turn (channels chunk for SMS internally if needed).
  const ctx: ToolContext = {
    familyMemberId: member.familyMemberId,
    channel: 'chat',
    requestId: randomUUID(),
  };

  const runner = (options.agent ?? runWithMetrics)(resolvedTurn, {
    history: priorHistory,
    ctx,
    sessionId: session.id,
  });

  const start = Date.now();
  const chunks: string[] = [];
  try {
    for await (const chunk of runner.textChunks) {
      chunks.push(chunk);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const logPayload: Record<string, unknown> = {
      requestId: ctx.requestId,
      err: message,
    };
    if (process.env.LOG_FULL_STACK === 'true' && err instanceof Error && err.stack) {
      logPayload.stack = err.stack;
    }
    logger.error(logPayload, 'chat:dispatcher agent run failed');
    await safeSend(
      channel,
      resolvedTurn.fromExternalId,
      'Sorry — something went wrong on my end. Try again in a moment.',
    );
    return;
  }
  const metrics = await runner.finalize();
  const latencyMs = Date.now() - start;
  const reply = chunks.join('').trim();

  if (reply) {
    await safeSend(channel, resolvedTurn.fromExternalId, reply);
  }

  await history.persistAssistantTurn(session.id, {
    text: reply,
    toolCalls: metrics.toolCalls.length ? metrics.toolCalls : null,
    toolResults: metrics.toolResults.length ? metrics.toolResults : null,
    latencyMs,
    inputTokens: metrics.inputTokens || null,
    outputTokens: metrics.outputTokens || null,
  });
}

interface ResolvedMember {
  familyMemberId: string;
}

async function resolveMember(turn: ChatTurn): Promise<ResolvedMember | null> {
  const db = getDb();
  const rows = await db
    .select({
      familyMemberId: memberChannels.familyMemberId,
    })
    .from(memberChannels)
    .where(
      and(
        eq(memberChannels.channel, turn.channel),
        eq(memberChannels.externalId, turn.fromExternalId),
        isNull(memberChannels.revokedAt),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  return { familyMemberId: row.familyMemberId };
}

async function executePendingConfirmation(
  channel: ReturnType<typeof adapterRegistry.getChannel>,
  sessionId: string,
  pending: confirmations.PendingConfirmationRow,
  turn: ChatTurn,
): Promise<void> {
  // We can early-return only if the channel actually exists; the caller has
  // already short-circuited otherwise.
  if (!channel) return;

  const tool = toolRegistry.get(pending.toolName);
  await confirmations.consume(pending.id);

  if (!tool) {
    await safeSend(
      channel,
      turn.fromExternalId,
      `Sorry — the staged action (${pending.toolName}) is no longer available.`,
    );
    return;
  }

  const ctx: ToolContext = {
    familyMemberId: turn.familyMemberId ?? null,
    channel: 'chat',
    requestId: randomUUID(),
  };

  let summary: string;
  let toolResultPayload: unknown;
  let isError = false;
  try {
    toolResultPayload = await tool.handler(pending.toolInput, ctx);
    summary = `Done. ${capitalize(humanReadableConfirmation(pending.toolName, pending.toolInput))}.`;
  } catch (err) {
    isError = true;
    toolResultPayload = err instanceof Error ? err.message : String(err);
    summary = `Couldn't complete that action: ${toolResultPayload}`;
  }

  await history.persistToolTurn(sessionId, {
    toolCalls: [{ id: pending.id, name: pending.toolName, input: pending.toolInput }],
    toolResults: [
      { toolUseId: pending.id, output: toolResultPayload, isError },
    ],
  });

  await safeSend(channel, turn.fromExternalId, summary);
}

function capitalize(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Channel `send()` failures must not nuke the dispatcher — log and continue.
 * The user may retry, or we may at least have persisted the turn.
 */
async function safeSend(
  channel: ReturnType<typeof adapterRegistry.getChannel>,
  externalId: string,
  message: string,
): Promise<void> {
  if (!channel) return;
  try {
    await channel.send(externalId, message);
  } catch (err) {
    process.stderr.write(
      `[chat:dispatcher] channel send failed: ${err instanceof Error ? err.message : String(err)}\n`,
    );
  }
}
