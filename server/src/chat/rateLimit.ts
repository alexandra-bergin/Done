import { getRedis } from './redis.js';

/**
 * Redis-backed token-bucket-ish rate limiter for inbound channel messages.
 *
 * Two windows are enforced per identity (`channel:externalId`):
 *
 *   - 5-minute rolling: `CHAT_RATE_LIMIT_PER_5MIN` (default 20)
 *   - daily rolling:    `CHAT_RATE_LIMIT_PER_DAY`  (default 200)
 *
 * Implementation: classic INCR + EXPIRE counters, one Redis key per window.
 * The first INCR in a window seeds the TTL; subsequent INCRs only touch the
 * counter. `check()` returns false (i.e. denied) if either counter exceeds
 * its cap. We do not roll back counters on denial — a noisy sender pays the
 * full window cost, which is the point.
 *
 * Failure mode: if Redis is unreachable we fail OPEN (allow the request) and
 * log to stderr. The dispatcher is the single chokepoint for inbound chat,
 * and a dead Redis is a worse user experience than over-quota messages.
 */

const FIVE_MIN_SEC = 5 * 60;
const ONE_DAY_SEC = 24 * 60 * 60;

function readIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export interface RateLimitConfig {
  per5MinLimit: number;
  perDayLimit: number;
}

export function readRateLimitConfig(): RateLimitConfig {
  return {
    per5MinLimit: readIntEnv('CHAT_RATE_LIMIT_PER_5MIN', 20),
    perDayLimit: readIntEnv('CHAT_RATE_LIMIT_PER_DAY', 200),
  };
}

function fiveMinKey(identity: string): string {
  return `chat:rate:5m:${identity}`;
}

function dayKey(identity: string): string {
  return `chat:rate:1d:${identity}`;
}

/**
 * Check (and consume) one inbound-message slot for the given identity.
 * Returns true if both rolling windows still have budget; false otherwise.
 *
 * `identity` is `${channel}:${externalId}` for ordinary use. Tests can pass
 * arbitrary strings.
 */
export async function check(identity: string, cfg: RateLimitConfig = readRateLimitConfig()): Promise<boolean> {
  const redis = getRedis();
  const fiveKey = fiveMinKey(identity);
  const dKey = dayKey(identity);

  try {
    // Pipeline both INCRs and the conditional EXPIREs. Using EX/NX-style
    // semantics via two-step INCR + EXPIRE is fine here: the EXPIRE only
    // takes effect if the counter just crossed from 0 → 1 (the result of
    // INCR being exactly 1).
    const pipeline = redis.multi();
    pipeline.incr(fiveKey);
    pipeline.incr(dKey);
    pipeline.ttl(fiveKey);
    pipeline.ttl(dKey);
    const results = (await pipeline.exec()) ?? [];

    // ioredis exec returns Array<[err, result]>. Defensive nullable handling.
    const fiveCount = Number((results[0]?.[1] as number | string | undefined) ?? 0);
    const dayCount = Number((results[1]?.[1] as number | string | undefined) ?? 0);
    const fiveTtl = Number((results[2]?.[1] as number | string | undefined) ?? -2);
    const dayTtl = Number((results[3]?.[1] as number | string | undefined) ?? -2);

    // Seed the TTL on first INCR (count===1) or whenever Redis reports no TTL.
    const expirePipeline = redis.multi();
    if (fiveCount === 1 || fiveTtl < 0) {
      expirePipeline.expire(fiveKey, FIVE_MIN_SEC);
    }
    if (dayCount === 1 || dayTtl < 0) {
      expirePipeline.expire(dKey, ONE_DAY_SEC);
    }
    await expirePipeline.exec();

    if (fiveCount > cfg.per5MinLimit) return false;
    if (dayCount > cfg.perDayLimit) return false;
    return true;
  } catch (err) {
    // Fail open — better to over-serve than to lock everyone out on a Redis blip.
    process.stderr.write(
      `[chat:rateLimit] redis error, failing open: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return true;
  }
}

/**
 * Build the canonical identity string for a ChatTurn-like input.
 */
export function identityFor(channel: string, externalId: string): string {
  return `${channel}:${externalId}`;
}

const LOGIN_WINDOW_SEC = 10 * 60;
const LOGIN_MAX_ATTEMPTS = 5;

export interface LoginRateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

/**
 * Generic INCR+EXPIRE rate-limit check against a Redis key. Fails open if
 * Redis is unreachable (logged to stderr). Used by `/auth/login` to throttle
 * brute-force attempts at 5/10min per IP.
 */
export async function checkFixedWindow(
  key: string,
  limit: number,
  windowSec: number,
): Promise<LoginRateLimitResult> {
  const redis = getRedis();
  try {
    const pipeline = redis.multi();
    pipeline.incr(key);
    pipeline.ttl(key);
    const results = (await pipeline.exec()) ?? [];
    const count = Number((results[0]?.[1] as number | string | undefined) ?? 0);
    const ttl = Number((results[1]?.[1] as number | string | undefined) ?? -2);
    if (count === 1 || ttl < 0) {
      await redis.expire(key, windowSec);
    }
    if (count > limit) {
      const retry = ttl > 0 ? ttl : windowSec;
      return { allowed: false, retryAfterSec: retry };
    }
    return { allowed: true, retryAfterSec: 0 };
  } catch (err) {
    process.stderr.write(
      `[rateLimit:fixedWindow] redis error, failing open: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return { allowed: true, retryAfterSec: 0 };
  }
}

/** Throttle `/auth/login` to 5 attempts per IP per 10 minutes. */
export async function checkLoginAttempt(ip: string): Promise<LoginRateLimitResult> {
  return checkFixedWindow(`auth:login:${ip}`, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_SEC);
}
