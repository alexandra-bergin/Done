import IORedis, { type Redis } from 'ioredis';

/**
 * Lazy singleton ioredis client used by chat history + rate limiter.
 *
 * Reads `REDIS_URL` once on first access. Lazily connecting keeps the test
 * harness (and any code path that doesn't actually touch chat features) from
 * trying to dial Redis at import time. `closeRedis()` is exposed so the
 * orchestrator can drain connections during graceful shutdown.
 */
let _redis: Redis | undefined;

function resolveRedisUrl(): string {
  return process.env.REDIS_URL ?? 'redis://localhost:6379';
}

export function getRedis(): Redis {
  if (!_redis) {
    _redis = new IORedis(resolveRedisUrl(), {
      // Don't crash the process if Redis is briefly unavailable — let
      // call sites surface a clearer error and fail open or closed.
      maxRetriesPerRequest: 3,
      // Tune later via env if needed; defaults are reasonable.
      lazyConnect: false,
    });
  }
  return _redis;
}

export async function closeRedis(): Promise<void> {
  if (!_redis) return;
  try {
    await _redis.quit();
  } catch {
    // Swallow — quit() throws if the connection is already closed.
  } finally {
    _redis = undefined;
  }
}

/**
 * Test-only hook: replace the singleton client with a stub.
 * Returns the previous client so tests can restore it.
 */
export function __setRedisForTests(client: Redis | undefined): Redis | undefined {
  const prev = _redis;
  _redis = client;
  return prev;
}
