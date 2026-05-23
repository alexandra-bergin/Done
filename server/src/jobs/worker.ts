import { logger } from '../lib/logger.js';
import { startScheduler } from './scheduler.js';

/**
 * Background worker process. Currently runs the in-process scheduler in a
 * dedicated container so the API process stays focused on serving requests.
 * BullMQ queue consumers will be added here as the parse + sync workloads
 * grow beyond what node-cron can handle directly.
 */
async function main(): Promise<void> {
  logger.info('worker: starting family-center scheduler');
  const scheduler = startScheduler();

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'worker: shutting down');
    scheduler.stop();
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Stay alive — node-cron keeps the event loop populated.
  await new Promise(() => undefined);
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : String(err) }, 'worker fatal');
  process.exit(1);
});
