import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { logger } from './lib/logger.js';

function readAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS;
  if (raw && raw.trim().length > 0) {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }
  if (process.env.NODE_ENV !== 'production') {
    return ['http://localhost:3000'];
  }
  return [];
}

export function createApp(): Express {
  const app = express();
  const allowed = readAllowedOrigins();

  app.use(
    cors({
      credentials: true,
      origin(origin, cb) {
        // No-origin requests (curl, server-to-server, same-origin) are allowed.
        if (!origin) return cb(null, true);
        if (allowed.includes(origin)) return cb(null, true);
        logger.warn({ origin }, 'cors: rejected origin');
        return cb(new Error('Origin not allowed'));
      },
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'family-center-api' });
  });

  return app;
}
