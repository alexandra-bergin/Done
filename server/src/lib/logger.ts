import { pino, type Logger } from 'pino';

/**
 * Shared pino logger. In development we attempt to load pino-pretty for human-
 * readable output; if it's not installed we silently fall back to plain JSON.
 * Production always emits JSON so log shippers can parse it.
 */

const isDev = process.env.NODE_ENV !== 'production';
const level = process.env.LOG_LEVEL ?? (isDev ? 'debug' : 'info');

function createLogger(): Logger {
  if (isDev) {
    try {
      // require.resolve via createRequire would force a sync check; we just try
      // the transport config and let pino fall back if pino-pretty is missing.
      return pino({
        level,
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l' },
        },
      });
    } catch {
      // Fall through to JSON logger below.
    }
  }
  return pino({ level });
}

export const logger: Logger = createLogger();
