import { Router, type Request, type Response } from 'express';
import { syncGoogleCalendarIntegration } from '../../integrations/google/calendar/syncJob.js';
import { logger } from '../../lib/logger.js';

const router: Router = Router();

/**
 * POST /webhooks/google-calendar
 *
 * Google Calendar pushes lightweight notifications (pings) here when a watched calendar changes.
 * We extract the integrationId from the `x-goog-channel-token` header (which we set during the watch initiation)
 * and trigger an asynchronous sync run.
 */
router.post('/webhooks/google-calendar/:integrationId?', (req: Request, res: Response) => {
  const channelId = req.headers['x-goog-channel-id'];
  const resourceId = req.headers['x-goog-resource-id'];
  const resourceState = req.headers['x-goog-resource-state'];
  const integrationId = req.headers['x-goog-channel-token'] || req.params.integrationId;

  // Acknowledge the notification immediately with a 200 OK per Google specification
  res.status(200).send('OK');

  if (resourceState === 'sync') {
    logger.info({ integrationId }, 'webhooks/google-calendar: sync channel established');
    return;
  }

  if (typeof integrationId !== 'string' || integrationId.length === 0) {
    logger.warn('webhooks/google-calendar: ping with missing or invalid channel token');
    return;
  }

  // Trigger sync asynchronously in the background so we don't block
  void syncGoogleCalendarIntegration(integrationId)
    .then((result) => {
      logger.info(
        {
          integrationId,
          raw: result.rawCount,
          inserted: result.inserted,
          updated: result.updated,
        },
        'webhooks/google-calendar: synced on webhook ping',
      );
    })
    .catch((err) => {
      logger.error(
        { integrationId, err: err instanceof Error ? err.message : String(err) },
        'webhooks/google-calendar: sync failed on webhook ping',
      );
    });
});

export default router;
