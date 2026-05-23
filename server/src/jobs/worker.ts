import { startScheduler } from './scheduler.js';

/**
 * Background worker process. Currently runs the in-process scheduler in a
 * dedicated container so the API process stays focused on serving requests.
 * BullMQ queue consumers will be added here as the parse + sync workloads
 * grow beyond what node-cron can handle directly.
 */
async function main(): Promise<void> {
  console.log('[worker] starting family-center scheduler');
  const scheduler = startScheduler();

  const shutdown = (signal: string) => {
    console.log(`[worker] received ${signal}, shutting down`);
    scheduler.stop();
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Stay alive — node-cron keeps the event loop populated.
  await new Promise(() => undefined);
}

main().catch((err) => {
  console.error('[worker] fatal', err);
  process.exit(1);
});
