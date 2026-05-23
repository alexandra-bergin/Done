import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';

export function createApp(): Express {
  const app = express();
  app.use(cors({ origin: true, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'family-center-api' });
  });

  return app;
}
