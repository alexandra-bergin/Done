import { createApp } from './app.js';
import { bootstrap } from './bootstrap.js';
import { startScheduler } from './jobs/scheduler.js';

const port = Number(process.env.PORT ?? 4000);
const app = createApp();

bootstrap(app)
  .then((result) => {
    console.log(
      `[bootstrap] adapters=${result.registeredAdapters.length} tools=${result.registeredTools.length}`,
    );

    // Start the cron scheduler (Calendar + Weather sync jobs)
    const scheduler = startScheduler();
    console.log('[bootstrap] cron scheduler started');

    const server = app.listen(port, () => {
      console.log(`family-center api listening on :${port}`);
    });

    // Handle shutdown gracefully
    process.on('SIGTERM', () => {
      console.log('SIGTERM received, shutting down scheduler and server...');
      scheduler.stop();
      server.close();
    });
  })
  .catch((err) => {
    console.error('[bootstrap] fatal', err);
    process.exit(1);
  });
