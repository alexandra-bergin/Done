import { Router, type Request, type Response } from 'express';
import {
  checkPassphrase,
  clearSession,
  issueSession,
  requirePassphrase,
} from '../auth/passphrase.js';
import { checkLoginAttempt } from '../chat/rateLimit.js';
import { getDb } from '../db/client.js';
import { households as householdsTable } from '../db/schema.js';

/**
 * Routes for the household passphrase auth gate.
 *
 *   POST /auth/login     -> body { passphrase } -> { ok: true } on match
 *   POST /auth/logout    -> 204
 *   GET  /api/me         -> 200 with household summary if signed in, 401 otherwise
 *
 * Session is an HMAC-signed cookie issued by `auth/passphrase.ts`. There
 * is no per-user identity in Wave 1 — a valid cookie means "the
 * household passphrase has been entered on this browser".
 */

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET ?? process.env.HOUSEHOLD_PASSPHRASE;
  if (!secret) {
    throw new Error(
      'SESSION_SECRET (or HOUSEHOLD_PASSPHRASE fallback) must be set to issue sessions',
    );
  }
  return secret;
}

function getExpectedPassphrase(): string {
  const expected = process.env.HOUSEHOLD_PASSPHRASE;
  if (!expected) {
    throw new Error('HOUSEHOLD_PASSPHRASE is not configured');
  }
  return expected;
}

const router: Router = Router();

/**
 * POST /auth/login
 *
 * Body: { passphrase: string }
 *
 * On match: issues a signed session cookie and replies { ok: true }.
 * On mismatch / missing input: 401 { error: 'invalid_passphrase' }.
 */
router.post('/auth/login', async (req: Request, res: Response) => {
  const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  const rl = await checkLoginAttempt(ip);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ error: 'too_many_attempts', retryAfterSec: rl.retryAfterSec });
    return;
  }

  const submitted =
    typeof req.body?.passphrase === 'string' ? (req.body.passphrase as string) : null;
  if (!submitted) {
    res.status(400).json({ error: 'missing_passphrase' });
    return;
  }

  let expected: string;
  let secret: string;
  try {
    expected = getExpectedPassphrase();
    secret = getSessionSecret();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'auth_misconfigured', message });
    return;
  }

  if (!checkPassphrase(submitted, expected)) {
    res.status(401).json({ error: 'invalid_passphrase' });
    return;
  }

  issueSession(res, secret);
  res.json({ ok: true });
});

/**
 * POST /auth/logout
 *
 * Clears the session cookie. Always responds 204 — idempotent so the
 * client can call it without first checking auth state.
 */
router.post('/auth/logout', (_req: Request, res: Response) => {
  clearSession(res);
  res.status(204).end();
});

/**
 * GET /api/me
 *
 * Behind `requirePassphrase`. Returns a small summary of the household
 * (the first row of the `households` table, if any) so the frontend can
 * label the dashboard. The mere fact that the request reaches this
 * handler means the cookie verified.
 */
router.get(
  '/api/me',
  (req, res, next) => {
    let secret: string;
    try {
      secret = getSessionSecret();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: 'auth_misconfigured', message });
      return;
    }
    return requirePassphrase(secret)(req, res, next);
  },
  async (_req: Request, res: Response) => {
    try {
      const db = getDb();
      const rows = await db.select().from(householdsTable).limit(1);
      const household = rows[0]
        ? {
            id: rows[0].id,
            name: rows[0].name,
            timezone: rows[0].timezone,
            zip: rows[0].zip,
          }
        : null;
      res.json({ ok: true, household });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: 'me_lookup_failed', message });
    }
  },
);

export default router;
