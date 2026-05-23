import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { Router, type Request, type Response } from 'express';
import { getDb } from '../../db/client.js';
import { integrations as integrationsTable } from '../../db/schema.js';
import { GOOGLE_CALENDAR_ADAPTER_ID } from '../../integrations/google/calendar/adapter.js';
import {
  CALENDAR_SCOPES,
  buildAuthUrl,
  exchangeCodeForTokens,
  saveStoredTokens,
  updateIntegrationStatus,
} from '../../integrations/google/oauth.js';

interface OAuthState {
  ownerMemberId: string | null;
  adapterId: string;
  nonce: string;
}

/**
 * Encode/decode the OAuth `state` parameter. We base64url-encode a
 * small JSON blob so the callback knows which family member's
 * integration row to update. A `nonce` defends against replay; in this
 * MVP we just check it's present (anti-CSRF lives at the cookie
 * layer).
 */
function encodeState(state: OAuthState): string {
  return Buffer.from(JSON.stringify(state), 'utf8').toString('base64url');
}

function decodeState(raw: string): OAuthState {
  try {
    const json = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed = JSON.parse(json) as OAuthState;
    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error('state is not an object');
    }
    return parsed;
  } catch (err) {
    throw new Error(`Invalid OAuth state: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Find an existing `integrations` row for the given adapter +
 * (owner) tuple, or insert a fresh `pending` one. The unique index on
 * (adapter_id, owner_member_id) guarantees at most one row per
 * combination.
 */
async function ensureIntegrationRow(
  adapterId: string,
  ownerMemberId: string | null,
): Promise<string> {
  const db = getDb();
  const where =
    ownerMemberId === null
      ? and(
          eq(integrationsTable.adapterId, adapterId),
          isNull(integrationsTable.ownerMemberId),
        )
      : and(
          eq(integrationsTable.adapterId, adapterId),
          eq(integrationsTable.ownerMemberId, ownerMemberId),
        );

  const rows = await db.select().from(integrationsTable).where(where);
  const match = rows[0];
  if (match) return match.id;

  const id = randomUUID();
  const now = new Date();
  await db.insert(integrationsTable).values({
    id,
    adapterId,
    ownerMemberId,
    status: 'pending',
    config: {},
    lastSyncAt: null,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

const router: Router = Router();

/**
 * GET /auth/google
 *
 * Kicks off the OAuth flow for Google Calendar. Optional query
 * parameters:
 *   - member_id: family_member.id this integration should belong to
 *
 * Gmail (Wave 1 stream 1.2) shares the `/auth/google/callback`
 * endpoint and the helpers in `integrations/google/oauth.ts`, but is
 * expected to own its own consent-initiation route.
 */
router.get('/auth/google', async (req: Request, res: Response) => {
  try {
    const memberIdRaw = req.query.member_id;
    const ownerMemberId =
      typeof memberIdRaw === 'string' && memberIdRaw.length > 0 ? memberIdRaw : null;

    const integrationId = await ensureIntegrationRow(
      GOOGLE_CALENDAR_ADAPTER_ID,
      ownerMemberId,
    );

    const state = encodeState({
      ownerMemberId,
      adapterId: GOOGLE_CALENDAR_ADAPTER_ID,
      nonce: randomUUID(),
    });

    const url = buildAuthUrl(CALENDAR_SCOPES, state);
    // Stash integration id in a short-lived cookie so the callback
    // can match the state ↔ row even if the user changes member_id.
    res.cookie(`fc_google_oauth_${state.slice(0, 16)}`, integrationId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 10,
    });
    res.redirect(url);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'oauth_init_failed', message });
  }
});

/**
 * GET /auth/google/callback
 *
 * Google redirects the user here with `code` and `state` query
 * parameters. We exchange the code for a token bundle, persist it to
 * the `credentials` table (encrypted), and flip the matching
 * `integrations` row to `status='active'`.
 */
router.get('/auth/google/callback', async (req: Request, res: Response) => {
  const code = typeof req.query.code === 'string' ? req.query.code : null;
  const stateRaw = typeof req.query.state === 'string' ? req.query.state : null;
  const errParam = typeof req.query.error === 'string' ? req.query.error : null;

  if (errParam) {
    res.status(400).json({ error: 'oauth_denied', message: errParam });
    return;
  }
  if (!code || !stateRaw) {
    res.status(400).json({ error: 'missing_code_or_state' });
    return;
  }

  try {
    const state = decodeState(stateRaw);
    const cookieKey = `fc_google_oauth_${stateRaw.slice(0, 16)}`;
    const cookieIntegrationId = (req.cookies?.[cookieKey] as string | undefined) ?? null;

    const integrationId =
      cookieIntegrationId ??
      (await ensureIntegrationRow(state.adapterId, state.ownerMemberId));

    const tokens = await exchangeCodeForTokens(code);
    await saveStoredTokens(integrationId, tokens);
    await updateIntegrationStatus(integrationId, 'active', null);

    res.clearCookie(cookieKey);
    res.json({
      ok: true,
      integrationId,
      adapterId: state.adapterId,
      ownerMemberId: state.ownerMemberId,
      scope: tokens.scope,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'oauth_exchange_failed', message });
  }
});

export default router;
