import { sql } from 'drizzle-orm';
import { getDb, schema } from '../../db/client.js';
import { logger } from '../../lib/logger.js';
import {
  WeatherAdapter,
  weatherAdapter,
  readConfiguredZips,
} from './adapter.js';
import type { AdapterContext } from '../../core/IntegrationAdapter.js';

/**
 * Result of a single weather sync run, useful for tests and logs.
 */
export interface WeatherSyncResult {
  upserted: number;
  zips: string[];
  error?: string;
}

/** Build a stable ID for a (zip, date) row so re-runs upsert in place. */
function rowId(zip: string, date: string): string {
  return `weather:${zip}:${date}`;
}

/**
 * Build a minimal AdapterContext for the public weather adapter. It needs no
 * credentials, no integration row — the public-API kind has no auth.
 */
function buildContext(): AdapterContext {
  return {
    integrationId: 'weather',
    ownerMemberId: null,
    config: {},
    getCredentials: async () => ({}),
    setCredentials: async () => {
      /* noop */
    },
  };
}

/**
 * Run the weather sync once: pull a 7-day forecast for every configured zip
 * and upsert into `weather_daily`. Network or DB failures are caught and
 * logged so the next cron run can simply retry — never throws.
 */
export async function runWeatherSync(
  adapter: WeatherAdapter = weatherAdapter,
): Promise<WeatherSyncResult> {
  const zips = readConfiguredZips();
  const ctx = buildContext();

  try {
    const raws = await adapter.sync(ctx);
    if (raws.length === 0) {
      return { upserted: 0, zips };
    }

    const db = getDb();
    const now = new Date();
    let upserted = 0;

    for (const raw of raws) {
      const records = adapter.normalize(raw, ctx);
      for (const rec of records) {
        if (rec.type !== 'weather') continue;
        const day = rec.data;
        try {
          await db
            .insert(schema.weatherDaily)
            .values({
              id: rowId(day.zip, day.date),
              zip: day.zip,
              date: day.date,
              highF: day.highF,
              lowF: day.lowF,
              precipitationProb: day.precipitationProb,
              summary: day.summary,
              fetchedAt: day.fetchedAt ?? now,
            })
            .onConflictDoUpdate({
              target: [schema.weatherDaily.zip, schema.weatherDaily.date],
              set: {
                highF: day.highF,
                lowF: day.lowF,
                precipitationProb: day.precipitationProb,
                summary: day.summary,
                fetchedAt: sql`excluded.fetched_at`,
              },
            });
          upserted += 1;
        } catch (err) {
          logger.warn(
            { zip: day.zip, date: day.date, err: err instanceof Error ? err.message : String(err) },
            'weather: upsert failed',
          );
        }
      }
    }

    return { upserted, zips };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn({ err: message }, 'weather: sync failed');
    return { upserted: 0, zips, error: message };
  }
}

/**
 * Cron expression for a daily 5am local run. The runner (foundation cron
 * scheduler in jobs/) is expected to consume this string + handler.
 */
export const WEATHER_CRON = '0 5 * * *';
