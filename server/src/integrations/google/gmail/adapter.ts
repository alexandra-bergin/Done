import { google, type gmail_v1 } from 'googleapis';
import type {
  EmailMessage,
  IntegrationKind,
  RawItem,
  UnifiedRecord,
} from '@family-center/shared';
import type {
  AdapterContext,
  IntegrationAdapter,
} from '../../../core/IntegrationAdapter.js';
import { getAuthorizedClient } from '../oauth.js';
import { syncGmail } from './syncJob.js';

/**
 * GmailAdapter — pulls raw email messages into `email_messages`.
 *
 * Required OAuth scope: `https://www.googleapis.com/auth/gmail.readonly`.
 * Stream 1.1 owns the OAuth flow and is responsible for prompting the
 * family member with Google's combined consent screen (Calendar + Gmail).
 * This adapter ASSUMES that consent has already been granted and that
 * `getAuthorizedClient(integrationId)` returns a credential-bearing client.
 *
 * NO PARSING here — Wave 2's invitation parser handles content extraction
 * and sets `parsedAt` on rows we insert with `parsedAt = null`.
 */
export class GmailAdapter implements IntegrationAdapter {
  readonly id = 'google-gmail';
  readonly kind: IntegrationKind = 'oauth';
  readonly displayName = 'Gmail';
  /** 10-minute polling interval per spec. */
  readonly pollIntervalSec = 600;

  /**
   * Verify we can reach Gmail with the credentials owned by stream 1.1.
   * No state mutation — stream 1.1's OAuth helper handles token refresh.
   */
  async authenticate(ctx: AdapterContext): Promise<void> {
    const oauth2 = await getAuthorizedClient(ctx.integrationId);
    const gmail = google.gmail({ version: 'v1', auth: oauth2 });
    await gmail.users.getProfile({ userId: 'me' });
  }

  /**
   * Pulls Gmail messages from the last 30 days, idempotently inserts new
   * rows into `email_messages`, and returns the raw payloads (full Gmail
   * API responses) so Wave 2 can parse them downstream.
   */
  async sync(ctx: AdapterContext, _since?: Date): Promise<RawItem[]> {
    return syncGmail(ctx);
  }

  /**
   * Convert a raw Gmail message payload into a UnifiedRecord<email>. The
   * raw payload is the full `gmail_v1.Schema$Message` returned by
   * `users.messages.get`. Wave 2 will replace this with a richer
   * normalisation (invitation extraction etc.); for now we surface the
   * already-stored `EmailMessage` shape.
   */
  normalize(raw: RawItem, _ctx: AdapterContext): UnifiedRecord[] {
    const msg = raw.payload as gmail_v1.Schema$Message;
    const headers = msg.payload?.headers ?? [];
    const subject = headerValue(headers, 'Subject') ?? '';
    const from = headerValue(headers, 'From') ?? '';
    const to = parseAddressList(headerValue(headers, 'To'));
    const { bodyText, bodyHtml } = extractBodies(msg.payload ?? null);
    const receivedAt = msg.internalDate
      ? new Date(Number(msg.internalDate))
      : raw.receivedAt;
    const data: EmailMessage = {
      // `email_messages.id` is set when we INSERT; for the in-memory
      // unified record we surface the gmail id (callers shouldn't depend
      // on this matching the row id).
      id: msg.id ?? raw.externalId,
      gmailMessageId: msg.id ?? raw.externalId,
      threadId: msg.threadId ?? '',
      receivedAt,
      from,
      to,
      subject,
      bodyText,
      bodyHtml,
      labels: msg.labelIds ?? [],
      parsedAt: null,
      classification: null,
    };
    return [{ type: 'email', data }];
  }
}

/** Look up an RFC 5322 header by case-insensitive name. */
export function headerValue(
  headers: gmail_v1.Schema$MessagePartHeader[],
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const h of headers) {
    if (h.name && h.name.toLowerCase() === lower) {
      return h.value ?? undefined;
    }
  }
  return undefined;
}

/**
 * Split an RFC 5322 address-list header (`To:` / `Cc:`) on commas while
 * ignoring commas inside quoted display names. We do not attempt full
 * RFC parsing — Wave 2's parser may further normalise these.
 */
export function parseAddressList(raw: string | undefined): string[] {
  if (!raw) return [];
  const out: string[] = [];
  let buf = '';
  let inQuotes = false;
  for (const ch of raw) {
    if (ch === '"') {
      inQuotes = !inQuotes;
      buf += ch;
      continue;
    }
    if (ch === ',' && !inQuotes) {
      const trimmed = buf.trim();
      if (trimmed) out.push(trimmed);
      buf = '';
      continue;
    }
    buf += ch;
  }
  const tail = buf.trim();
  if (tail) out.push(tail);
  return out;
}

/**
 * Decode Gmail's base64url-encoded message bodies. Walks the MIME tree
 * (handles `multipart/*` recursively) and returns the first text/plain
 * and first text/html parts encountered.
 */
export function extractBodies(payload: gmail_v1.Schema$MessagePart | null): {
  bodyText: string | null;
  bodyHtml: string | null;
} {
  let bodyText: string | null = null;
  let bodyHtml: string | null = null;

  const visit = (part: gmail_v1.Schema$MessagePart | null | undefined): void => {
    if (!part) return;
    const mime = (part.mimeType ?? '').toLowerCase();
    const data = part.body?.data;
    if (data) {
      if (mime === 'text/plain' && bodyText === null) {
        bodyText = decodeBase64Url(data);
      } else if (mime === 'text/html' && bodyHtml === null) {
        bodyHtml = decodeBase64Url(data);
      }
    }
    for (const child of part.parts ?? []) {
      visit(child);
    }
  };
  visit(payload);
  return { bodyText, bodyHtml };
}

export function decodeBase64Url(data: string): string {
  // Gmail returns base64url; Buffer accepts that encoding directly in
  // recent Node versions, but we normalise defensively.
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64').toString('utf8');
}
