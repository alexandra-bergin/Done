import { createApp } from './app.js';
import { bootstrap } from './bootstrap.js';
import { startScheduler } from './jobs/scheduler.js';
import { logger } from './lib/logger.js';

const port = Number(process.env.PORT ?? 4000);
const app = createApp();

bootstrap(app)
  .then((result) => {
    logger.info(
      { adapters: result.registeredAdapters.length, tools: result.registeredTools.length },
      'bootstrap complete',
    );

    // Start the cron scheduler (Calendar + Weather sync jobs)
    const scheduler = startScheduler();
    logger.info('bootstrap: cron scheduler started');

    const server = app.listen(port, () => {
      logger.info({ port }, 'family-center api listening');
    });

    // Handle shutdown gracefully
    process.on('SIGTERM', () => {
      logger.info('SIGTERM received, shutting down scheduler and server');
      scheduler.stop();
      server.close();
    });
  })
  .catch((err) => {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, 'bootstrap fatal');
    process.exit(1);
  });
