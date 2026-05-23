import { Router, type Request, type Response } from 'express';
import { dispatch } from '../../chat/dispatcher.js';
import {
  TwilioSignatureError,
  twilioSmsChannel,
} from '../../integrations/channels/twilio/index.js';
import { logger } from '../../lib/logger.js';

const router: Router = Router();

/**
 * POST /webhooks/twilio/sms
 *
 * Twilio posts inbound SMS as `application/x-www-form-urlencoded` (already
 * parsed by `express.urlencoded()` in app.ts). Flow:
 *
 *   1. Hand the request to the channel adapter for signature validation +
 *      ChatTurn construction.
 *   2. Acknowledge Twilio immediately with an empty TwiML `<Response/>` so the
 *      provider doesn't retry. SMS providers expect ack within a few seconds.
 *   3. Fire-and-forget the dispatch to the chat agent. Errors are caught and
 *      logged; we never surface them to Twilio because by this point the user
 *      will be receiving the agent's outbound reply on a separate REST call.
 *
 * Invalid signatures yield 403 with the original error logged for ops
 * debugging — see {@link TwilioSignatureError}.
 */
router.post('/webhooks/twilio/sms', async (req: Request, res: Response) => {
  let turn;
  try {
    turn = await twilioSmsChannel.verifyInbound(req);
  } catch (err) {
    if (err instanceof TwilioSignatureError) {
      logger.warn({ err: err.message }, 'twilio-webhook: signature rejected');
      res.status(403).type('text/plain').send('Forbidden');
      return;
    }
    logger.error({ err: err instanceof Error ? err.message : String(err) }, 'twilio-webhook: verifyInbound failed');
    res.status(400).type('text/plain').send('Bad Request');
    return;
  }

  // Ack Twilio immediately with empty TwiML; the actual reply is sent via the
  // REST API from the chat agent → channel adapter pipeline.
  res.status(200).type('text/xml').send('<?xml version="1.0" encoding="UTF-8"?><Response/>');

  // Background dispatch — we deliberately don't await before responding.
  void dispatch(turn).catch((err) => {
    logger.error(
      {
        channelMessageId: turn?.channelMessageId,
        from: turn?.fromExternalId,
        err: err instanceof Error ? err.message : String(err),
      },
      'twilio-webhook: dispatch failed',
    );
  });
});

export default router;
