import cron from 'node-cron';
import { syncAllGoogleCalendars } from '../integrations/google/calendar/syncJob.js';
import { runWeatherSync } from '../integrations/weather/syncJob.js';
import { syncAllGmail } from '../integrations/google/gmail/syncJob.js';
import { logger } from '../lib/logger.js';

/**
 * In-process cron scheduler. Each integration's syncJob is invoked on a
 * schedule from inside the API process for now. When traffic warrants, these
 * triggers can be moved into BullMQ enqueues so the worker process picks them
 * up instead — the syncJob functions themselves stay unchanged.
 */
export function startScheduler(): { stop: () => void } {
  const tasks: cron.ScheduledTask[] = [];

  const safeRun = (name: string, fn: () => Promise<unknown>) => async () => {
    try {
      await fn();
    } catch (err) {
      logger.warn({ job: name, err: err instanceof Error ? err.message : String(err) }, 'cron job failed');
    }
  };

  // Google Calendar — every 15 minutes.
  tasks.push(
    cron.schedule('*/15 * * * *', safeRun('google-calendar', syncAllGoogleCalendars), {
      scheduled: true,
    }),
  );

  // Weather — daily at 5am local.
  tasks.push(
    cron.schedule('0 5 * * *', safeRun('weather', runWeatherSync), {
      scheduled: true,
    }),
  );

  // Gmail — every 10 minutes.
  tasks.push(
    cron.schedule('*/10 * * * *', safeRun('gmail', syncAllGmail), {
      scheduled: true,
    }),
  );

  return {
    stop: () => {
      for (const t of tasks) t.stop();
    },
  };
}
