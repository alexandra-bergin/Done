import type { Request } from 'express';
import { Telegraf } from 'telegraf';
import { and, eq, isNull } from 'drizzle-orm';
import type { ChatTurn, RawItem, UnifiedRecord } from '@family-center/shared';
import type {
  AdapterContext,
  IntegrationAdapter,
} from '../../../core/IntegrationAdapter.js';
import type {
  ChannelAdapter,
  OutboundOptions,
} from '../../../core/ChannelAdapter.js';
import { getDb } from '../../../db/client.js';
import { memberChannels } from '../../../db/schema.js';

/**
 * Minimal shape of the inbound Telegram update fields we care about.
 * Telegraf's `Update` union type is large; we only read a few fields and
 * keep parsing defensive in case Telegram sends an update kind we didn't
 * subscribe to.
 */
interface TelegramInboundMessage {
  message_id: number;
  date: number;
  text?: string;
  chat: { id: number };
}

interface TelegramInboundUpdate {
  update_id?: number;
  message?: TelegramInboundMessage;
}

/** Telegram caps text messages at 4096 UTF-16 code units. */
const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

/**
 * Split a long string into chunks of at most `maxLen` characters, preferring
 * to break on a newline within the last 200 chars of each chunk so that we
 * don't slice mid-paragraph. Falls back to a hard cut if no newline is found.
 */
function splitForTelegram(message: string, maxLen = TELEGRAM_MAX_MESSAGE_LENGTH): string[] {
  if (message.length <= maxLen) return [message];

  const out: string[] = [];
  let remaining = message;
  while (remaining.length > maxLen) {
    const slice = remaining.slice(0, maxLen);
    const lastNewline = slice.lastIndexOf('\n');
    const cut = lastNewline > maxLen - 200 ? lastNewline + 1 : maxLen;
    out.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut);
  }
  if (remaining.length > 0) out.push(remaining);
  return out;
}

/**
 * Channel adapter for Telegram. Implements `ChannelAdapter`:
 *   - `verifyInbound(req)` parses the Telegraf `Update` payload Telegram POSTs
 *     to our webhook, looks up the sender in `member_channels`, and produces a
 *     `ChatTurn` for the dispatcher.
 *   - `send(externalId, message, opts?)` posts a message to the given Telegram
 *     chat, optionally as a reply to a prior message.
 *
 * Telegram webhooks are not signed; the standard validation is a long random
 * secret embedded in the webhook URL path. The route layer in
 * `server/src/routes/webhooks/telegram.ts` enforces that — this class assumes
 * the request has already been authenticated.
 */
export class TelegramChannel implements ChannelAdapter {
  readonly id = 'telegram';
  readonly kind = 'channel' as const;
  readonly displayName = 'Telegram';
  /** Channels are event-driven via webhook — no polling. */
  readonly pollIntervalSec = 0;

  private bot: Telegraf | undefined;

  /**
   * Lazily build the Telegraf client. We avoid constructing it at module
   * load so that tests / non-runtime imports don't blow up if
   * `TELEGRAM_BOT_TOKEN` is unset.
   */
  private getBot(): Telegraf {
    if (!this.bot) {
      const token = process.env.TELEGRAM_BOT_TOKEN;
      if (!token) {
        throw new Error('TELEGRAM_BOT_TOKEN is not set');
      }
      this.bot = new Telegraf(token);
    }
    return this.bot;
  }

  /**
   * Validate that we have a working bot token. Called by the orchestrator on
   * boot. We optimistically call `getMe()` which round-trips to Telegram and
   * 401s if the token is rotated/revoked.
   */
  async authenticate(_ctx: AdapterContext): Promise<void> {
    const bot = this.getBot();
    try {
      await bot.telegram.getMe();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`Telegram authentication failed: ${message}`);
    }
  }

  /**
   * Channel adapters don't sync historical data — every inbound message is
   * pushed via webhook and routed straight to the dispatcher.
   */
  async sync(_ctx: AdapterContext, _since?: Date): Promise<RawItem[]> {
    return [];
  }

  /** Channel adapters don't produce normalized records. */
  normalize(_raw: RawItem, _ctx: AdapterContext): UnifiedRecord[] {
    return [];
  }

  /**
   * Parse a Telegram webhook POST body (a Telegraf `Update`) into a
   * `ChatTurn`. Looks up the sender in `member_channels` to resolve them
   * to a `family_member.id`; sets `familyMemberId = null` if unmapped.
   *
   * NOTE: Non-allowlisted senders are surfaced with `familyMemberId = null`
   * rather than rejected here. The dispatcher / chat agent (Wave 1.7) is
   * responsible for sending the bounce reply ("you're not allowed to chat
   * with the family bot"). This keeps the adapter dumb about policy.
   */
  async verifyInbound(req: Request): Promise<ChatTurn> {
    const update = (req.body ?? {}) as TelegramInboundUpdate;
    const message = update.message;
    if (!message || typeof message !== 'object') {
      throw new Error('Telegram webhook body missing `message`');
    }

    const chatId = message.chat?.id;
    const messageId = message.message_id;
    const date = message.date;
    if (chatId === undefined || messageId === undefined || date === undefined) {
      throw new Error('Telegram message missing chat.id / message_id / date');
    }

    const externalId = String(chatId);
    const familyMemberId = await this.lookupMemberId(externalId);

    // `text` is only present on text messages; other update kinds (photo,
    // sticker, etc.) leave it undefined. We coerce to '' so the chat agent
    // sees a turn it can decide to ignore.
    const text = typeof message.text === 'string' ? message.text : '';

    return {
      channel: 'telegram',
      channelMessageId: String(messageId),
      fromExternalId: externalId,
      familyMemberId,
      text,
      // Attachments are deferred to Wave 2 — Wave 1 handles text-only.
      attachments: undefined,
      receivedAt: new Date(date * 1000),
    };
  }

  /**
   * Send a text message to the Telegram chat identified by `externalId`.
   * Splits messages longer than Telegram's 4096-char cap into multiple
   * sequential sends. Only the first chunk inherits `replyToMessageId`.
   */
  async send(
    externalId: string,
    message: string,
    opts?: OutboundOptions,
  ): Promise<void> {
    const bot = this.getBot();
    const chunks = splitForTelegram(message);
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      if (chunk === undefined) continue;
      const replyId = i === 0 && opts?.replyToMessageId ? opts.replyToMessageId : undefined;
      await bot.telegram.sendMessage(
        externalId,
        chunk,
        replyId
          ? { reply_parameters: { message_id: Number(replyId) } }
          : undefined,
      );
    }
  }

  /**
   * Look up `(channel='telegram', externalId)` in `member_channels` and
   * return the matching `family_member.id` if the row is still active
   * (i.e. `revokedAt IS NULL`). Otherwise null.
   */
  private async lookupMemberId(externalId: string): Promise<string | null> {
    const db = getDb();
    const rows = await db
      .select({ id: memberChannels.familyMemberId })
      .from(memberChannels)
      .where(
        and(
          eq(memberChannels.channel, 'telegram'),
          eq(memberChannels.externalId, externalId),
          isNull(memberChannels.revokedAt),
        ),
      )
      .limit(1);
    return rows[0]?.id ?? null;
  }
}

/** Module-level singleton — one Telegraf client per process. */
export const telegramChannel = new TelegramChannel();

// Re-export the adapter type alias for symmetry with other integrations,
// even though `IntegrationAdapter` is satisfied via the `ChannelAdapter`
// interface chain.
export type { IntegrationAdapter };
