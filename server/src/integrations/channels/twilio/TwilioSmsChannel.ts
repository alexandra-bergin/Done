import type { Request } from 'express';
import twilio from 'twilio';
import type { Twilio } from 'twilio';
import { and, eq, isNull } from 'drizzle-orm';
import type {
  ChatTurn,
  RawItem,
  UnifiedRecord,
} from '@family-center/shared';
import type {
  AdapterContext,
} from '../../../core/IntegrationAdapter.js';
import type {
  ChannelAdapter,
  OutboundOptions,
} from '../../../core/ChannelAdapter.js';
import { getDb } from '../../../db/client.js';
import { memberChannels } from '../../../db/schema.js';
import { logger } from '../../../lib/logger.js';

/** Hard SMS chunk size. Stays well under Twilio's 1600-segment limit and avoids
 *  multi-segment carrier billing surprises. */
const SMS_CHUNK_LIMIT = 1500;

/** Errors thrown by `verifyInbound()` when Twilio's signature check fails. The
 *  webhook route catches this name to respond 403. */
export class TwilioSignatureError extends Error {
  override readonly name = 'TwilioSignatureError';
  constructor(message: string) {
    super(message);
  }
}

interface TwilioEnv {
  accountSid: string;
  authToken: string;
  fromNumber: string | null;
  messagingServiceSid: string | null;
  publicBaseUrl: string;
}

/** Read Twilio env vars; throws if SID or auth token are absent. */
function readEnv(): TwilioEnv {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) {
    throw new Error(
      'Twilio SMS channel requires TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN env vars',
    );
  }
  const fromNumber = process.env.TWILIO_PHONE_NUMBER ?? null;
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID ?? null;
  if (!fromNumber && !messagingServiceSid) {
    throw new Error(
      'Twilio SMS channel requires TWILIO_PHONE_NUMBER or TWILIO_MESSAGING_SERVICE_SID',
    );
  }
  const publicBaseUrl = (process.env.PUBLIC_BASE_URL ?? '').replace(/\/+$/, '');
  return { accountSid, authToken, fromNumber, messagingServiceSid, publicBaseUrl };
}

/**
 * Split a long reply into <=`limit` character chunks. Greedy from the end of
 * the window: prefer breaking on a sentence boundary (".!?"), then any
 * whitespace, otherwise fall back to a hard cut so we never split inside a
 * word unless the word itself is longer than `limit`.
 *
 * - Strips redundant whitespace at chunk boundaries so chunks read cleanly.
 * - Returns an empty array for empty input (the caller skips empty messages).
 */
export function chunkSms(text: string, limit = SMS_CHUNK_LIMIT): string[] {
  const trimmed = text.trim();
  if (trimmed.length === 0) return [];
  if (trimmed.length <= limit) return [trimmed];

  const chunks: string[] = [];
  let remaining = trimmed;
  while (remaining.length > limit) {
    const window = remaining.slice(0, limit);

    // 1. Prefer the latest sentence boundary in the window.
    let cut = 0;
    for (const punct of ['. ', '! ', '? ', '.\n', '!\n', '?\n']) {
      const idx = window.lastIndexOf(punct);
      if (idx <= 0) continue;
      const candidate = idx + punct.length;
      if (candidate > cut) cut = candidate;
    }

    // 2. Fall back to the last whitespace boundary.
    if (cut === 0) {
      const wsMatch = window.match(/\s\S*$/);
      if (wsMatch && typeof wsMatch.index === 'number' && wsMatch.index > 0) {
        cut = wsMatch.index;
      }
    }

    // 3. Last resort: hard cut at the limit (only triggers for input with no
    //    whitespace within `limit` chars, e.g. a giant URL).
    if (cut === 0) cut = limit;

    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}

/** Flatten Express form-urlencoded body into the `Record<string,string>` shape
 *  Twilio's `validateRequest()` expects. Non-string values are coerced. */
function flattenParams(body: unknown): Record<string, string> {
  if (!body || typeof body !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    out[key] = typeof value === 'string' ? value : String(value);
  }
  return out;
}

/**
 * Twilio SMS channel adapter.
 *
 * - `id = 'sms'` so `AdapterRegistry.getChannel('sms')` (driven by
 *   `ChatTurn.channel`) resolves to this instance.
 * - `verifyInbound()` validates the X-Twilio-Signature header before building
 *   a ChatTurn, and resolves `familyMemberId` from `member_channels`.
 * - `send()` fans the reply out as 1500-char chunks via Twilio's REST API.
 *
 * `sync()` / `normalize()` are stubbed to satisfy `IntegrationAdapter`; SMS is
 * webhook-driven so there's no polling work to do.
 */
export class TwilioSmsChannel implements ChannelAdapter {
  readonly id = 'sms';
  readonly kind = 'channel' as const;
  readonly displayName = 'SMS (Twilio)';
  readonly pollIntervalSec = 0;

  private client: Twilio | null = null;
  private env: TwilioEnv | null = null;

  /** Read & cache env vars and build the Twilio REST client. Idempotent. */
  async authenticate(_ctx: AdapterContext): Promise<void> {
    this.env = readEnv();
    this.client = twilio(this.env.accountSid, this.env.authToken);
  }

  async sync(_ctx: AdapterContext, _since?: Date): Promise<RawItem[]> {
    return [];
  }

  normalize(_raw: RawItem, _ctx: AdapterContext): UnifiedRecord[] {
    return [];
  }

  /**
   * Validate Twilio's request signature, then translate the form body into a
   * ChatTurn. Throws `TwilioSignatureError` for bad signatures so the webhook
   * route can respond 403.
   */
  async verifyInbound(req: Request): Promise<ChatTurn> {
    const env = this.ensureEnv();
    const signature = req.header('X-Twilio-Signature') ?? req.header('x-twilio-signature');
    if (!signature) {
      throw new TwilioSignatureError('Missing X-Twilio-Signature header');
    }
    if (!env.publicBaseUrl) {
      throw new TwilioSignatureError(
        'PUBLIC_BASE_URL must be set so the Twilio signature can be verified',
      );
    }
    const params = flattenParams(req.body);
    const fullUrl = `${env.publicBaseUrl}/webhooks/twilio/sms`;

    let valid = false;
    try {
      valid = twilio.validateRequest(env.authToken, signature, fullUrl, params);
    } catch (err) {
      throw new TwilioSignatureError(
        `Twilio signature validation threw: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!valid) {
      throw new TwilioSignatureError('Invalid Twilio signature');
    }

    const from = params.From ?? '';
    const text = params.Body ?? '';
    const messageSid = params.MessageSid ?? params.SmsMessageSid ?? '';
    if (!from || !messageSid) {
      throw new TwilioSignatureError('Twilio webhook payload missing From or MessageSid');
    }

    const familyMemberId = await this.resolveFamilyMemberId(from);

    const turn: ChatTurn = {
      channel: 'sms',
      channelMessageId: messageSid,
      fromExternalId: from,
      familyMemberId,
      text,
      receivedAt: new Date(),
    };
    return turn;
  }

  /**
   * Send a (possibly long) message to an SMS recipient. Splits into chunks at
   * SMS_CHUNK_LIMIT, sent sequentially so they arrive in order.
   */
  async send(
    externalId: string,
    message: string,
    _opts?: OutboundOptions,
  ): Promise<void> {
    const env = this.ensureEnv();
    const client = this.ensureClient();
    const chunks = chunkSms(message);
    if (chunks.length === 0) return;

    for (const chunk of chunks) {
      // Twilio's create() accepts either a `from` number OR a
      // `messagingServiceSid`; we prefer the messaging service when present
      // because it handles A2P 10DLC routing, sender pools, and opt-out
      // tracking automatically.
      if (env.messagingServiceSid) {
        await client.messages.create({
          to: externalId,
          body: chunk,
          messagingServiceSid: env.messagingServiceSid,
        });
      } else if (env.fromNumber) {
        await client.messages.create({
          to: externalId,
          body: chunk,
          from: env.fromNumber,
        });
      } else {
        // Should be unreachable — readEnv() enforces this invariant.
        throw new Error('Twilio SMS channel: no from number or messaging service configured');
      }
    }
  }

  /** Look up `(channel='sms', externalId=<phone>)` in member_channels. Active
   *  rows only — anything with `revokedAt` set returns null so the agent can
   *  send a "you're not allowlisted" bounce reply. */
  private async resolveFamilyMemberId(phone: string): Promise<string | null> {
    try {
      const db = getDb();
      const rows = await db
        .select({ familyMemberId: memberChannels.familyMemberId })
        .from(memberChannels)
        .where(
          and(
            eq(memberChannels.channel, 'sms'),
            eq(memberChannels.externalId, phone),
            isNull(memberChannels.revokedAt),
          ),
        )
        .limit(1);
      return rows[0]?.familyMemberId ?? null;
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'twilio-sms: member_channels lookup failed');
      return null;
    }
  }

  private ensureEnv(): TwilioEnv {
    if (!this.env) this.env = readEnv();
    return this.env;
  }

  private ensureClient(): Twilio {
    if (!this.client) {
      const env = this.ensureEnv();
      this.client = twilio(env.accountSid, env.authToken);
    }
    return this.client;
  }
}

export const twilioSmsChannel = new TwilioSmsChannel();
