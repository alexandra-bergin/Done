import { Router, type Request, type Response } from 'express';
import { dispatch } from '../../chat/dispatcher.js';
import { telegramChannel } from '../../integrations/channels/telegram/TelegramChannel.js';
import { logger } from '../../lib/logger.js';

const router: Router = Router();

/**
 * POST /webhooks/telegram/:secret
 *
 * Telegram delivers updates by POSTing JSON to a URL we register via
 * `setWebhook`. The standard practice — given Telegram does not sign payloads
 * — is to embed a long random secret in the URL path and reject any request
 * whose `:secret` does not match `process.env.TELEGRAM_WEBHOOK_SECRET`.
 *
 * The secret's existence is validated at bootstrap (see `bootstrap.ts`); this
 * handler just performs the per-request match.
 *
 * Flow:
 *   1. Compare `req.params.secret` to the env secret. 401 on mismatch.
 *   2. Parse the inbound `Update` into a `ChatTurn` via the adapter.
 *   3. Respond 200 immediately so Telegram does not retry. Telegram retries
 *      aggressively on non-2xx, which would duplicate work.
 *   4. Dispatch the turn asynchronously (fire-and-forget, with logging).
 *
 * The adapter sets `familyMemberId = null` for senders not in
 * `member_channels`. The dispatcher / chat agent (Wave 1.7) decides whether
 * to bounce them — the route layer never inspects identity.
 */
router.post('/webhooks/telegram/:secret', async (req: Request, res: Response) => {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected || req.params.secret !== expected) {
    res.status(401).json({ error: 'invalid_secret' });
    return;
  }

  // Telegram only sends the kinds of updates we subscribed to via setWebhook,
  // but `verifyInbound` may still throw if the body is malformed (e.g. an
  // edited_message or a poll). We swallow those into a 200 because Telegram
  // would otherwise retry forever.
  let turn;
  try {
    turn = await telegramChannel.verifyInbound(req);
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : err },
      'webhooks/telegram could not parse update',
    );
    res.status(200).json({ ok: true, ignored: true });
    return;
  }

  // ACK Telegram before doing any heavy work. Telegram has a ~60s timeout
  // and retries aggressively on non-200, so we never want to block on the
  // dispatcher (which may call the LLM, hit the DB, etc.).
  res.status(200).json({ ok: true });

  void dispatch(turn).catch((err) => {
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      'webhooks/telegram dispatch failed',
    );
  });
});

export default router;
