import { desc, like, or } from 'drizzle-orm';
import { z } from 'zod';
import type { ToolDefinition } from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import { emailMessages } from '../../../db/schema.js';

/**
 * `search_inbox` — LIKE search over email_messages.subject and bodyText.
 * Returns lightweight rows (no full body) suitable for chat replies.
 */

const inputSchema = z.object({
  query: z.string().min(1).describe('Search string (case-insensitive, substring).'),
  limit: z.number().int().positive().max(100).optional().describe('Default 20.'),
});

export type SearchInboxInput = z.infer<typeof inputSchema>;

export interface InboxHit {
  id: string;
  from: string;
  subject: string;
  receivedAt: Date;
  snippet: string;
}

export type SearchInboxOutput = InboxHit[];

const SNIPPET_LEN = 200;

// Snippets are concatenated into downstream LLM prompts, so we strip ASCII
// control chars and Unicode zero-width / bidi-override codepoints, then cap
// length. Limits prompt-injection surface from attacker-controlled email
// bodies (e.g. hidden "ignore previous instructions" in zero-width text).
function makeSnippet(body: string | null): string {
  if (!body) return '';
  const stripped = body
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.length > SNIPPET_LEN ? `${stripped.slice(0, SNIPPET_LEN)}…` : stripped;
}

async function handler(input: SearchInboxInput): Promise<SearchInboxOutput> {
  const parsed = inputSchema.parse(input);
  const limit = parsed.limit ?? 20;
  // SQLite LIKE escaping: handle %, _ in the user query so they're treated literally.
  const escaped = parsed.query.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const pattern = `%${escaped}%`;

  const db = getDb();
  const rows = await db
    .select({
      id: emailMessages.id,
      fromAddr: emailMessages.fromAddr,
      subject: emailMessages.subject,
      receivedAt: emailMessages.receivedAt,
      bodyText: emailMessages.bodyText,
    })
    .from(emailMessages)
    .where(or(like(emailMessages.subject, pattern), like(emailMessages.bodyText, pattern)))
    .orderBy(desc(emailMessages.receivedAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    from: r.fromAddr,
    subject: r.subject,
    receivedAt: r.receivedAt,
    snippet: makeSnippet(r.bodyText),
  }));
}

export const searchInboxTool: ToolDefinition<SearchInboxInput, SearchInboxOutput> = {
  name: 'search_inbox',
  description:
    'Search email_messages by case-insensitive substring across subject and body. Returns up to `limit` (default 20) most-recent matches with a 200-char snippet.',
  kind: 'read',
  requiresConfirmation: false,
  inputSchema,
  handler,
};
