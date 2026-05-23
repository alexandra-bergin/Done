import { Router, type Request, type Response } from 'express';
import { and, eq, isNull, or, lte, desc } from 'drizzle-orm';
import { requirePassphrase } from '../auth/passphrase.js';
import { getDb } from '../db/client.js';
import { alerts } from '../db/schema.js';
import { logger } from '../lib/logger.js';

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET ?? process.env.HOUSEHOLD_PASSPHRASE;
  if (!secret) {
    throw new Error(
      'SESSION_SECRET (or HOUSEHOLD_PASSPHRASE fallback) must be set to verify sessions',
    );
  }
  return secret;
}

const router: Router = Router();

// Auth middleware applied to all alerts routes
router.use((req, res, next) => {
  let secret: string;
  try {
    secret = getSessionSecret();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'auth_misconfigured', message });
    return;
  }
  return requirePassphrase(secret)(req, res, next);
});

/**
 * GET /api/alerts
 * Fetch active alerts that are not dismissed and not currently snoozed
 */
router.get('/', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const now = new Date();

    const rows = await db
      .select()
      .from(alerts)
      .where(
        and(
          isNull(alerts.dismissedAt),
          or(
            isNull(alerts.snoozedUntil),
            lte(alerts.snoozedUntil, now)
          )
        )
      )
      .orderBy(desc(alerts.createdAt));

    res.json({ ok: true, alerts: rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err: message }, 'GET /api/alerts failed');
    res.status(500).json({ error: 'get_alerts_failed', message });
  }
});

/**
 * POST /api/alerts/:id/dismiss
 * Dismiss a specific alert by setting its dismissedAt timestamp
 */
router.post('/:id/dismiss', async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    if (typeof id !== 'string') {
      res.status(400).json({ error: 'invalid_id', message: 'ID parameter must be a string' });
      return;
    }

    const db = getDb();

    // Verify alert exists
    const existing = await db.select().from(alerts).where(eq(alerts.id, id)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'not_found', message: 'Alert not found' });
      return;
    }

    // Dismiss alert
    await db
      .update(alerts)
      .set({ dismissedAt: new Date() })
      .where(eq(alerts.id, id));

    res.json({ ok: true, message: 'Alert dismissed successfully' });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err: message }, 'POST /api/alerts/:id/dismiss failed');
    res.status(500).json({ error: 'dismiss_alert_failed', message });
  }
});

export default router;
