import type {
  RawItem,
  UnifiedRecord,
  WeatherDay,
} from '@family-center/shared';
import type {
  AdapterContext,
  IntegrationAdapter,
} from '../../core/IntegrationAdapter.js';
import { logger } from '../../lib/logger.js';

/** Coordinates resolved from a US zip code via Open-Meteo's geocoding API. */
interface ZipCoords {
  zip: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

/** Raw daily forecast row produced by `sync()` and consumed by `normalize()`. */
export interface WeatherRawDay {
  zip: string;
  date: string; // YYYY-MM-DD
  highF: number;
  lowF: number;
  precipitationProb: number; // 0-100
  weatherCode: number;
  summary: string;
  fetchedAt: Date;
}

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

/**
 * Map Open-Meteo WMO weather codes to a short human-readable summary.
 * Reference: https://open-meteo.com/en/docs (WMO Weather interpretation codes)
 */
export function summarizeWeatherCode(code: number): string {
  if (code === 0) return 'Clear';
  if (code >= 1 && code <= 3) return 'Partly cloudy';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 55) return 'Drizzle';
  if (code === 56 || code === 57) return 'Freezing drizzle';
  if (code >= 61 && code <= 65) return 'Rain';
  if (code === 66 || code === 67) return 'Freezing rain';
  if (code >= 71 && code <= 75) return 'Snow';
  if (code === 77) return 'Snow grains';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code === 95) return 'Thunderstorm';
  if (code === 96 || code === 99) return 'Thunderstorm with hail';
  return 'Unknown';
}

/** Parse the comma-separated WEATHER_ZIPS env var, falling back to a sane default. */
export function readConfiguredZips(): string[] {
  const raw = process.env.WEATHER_ZIPS ?? '10001';
  const zips = raw
    .split(',')
    .map((z) => z.trim())
    .filter((z) => z.length > 0);
  return zips.length > 0 ? zips : ['10001'];
}

interface GeocodeResponse {
  results?: Array<{
    name?: string;
    latitude: number;
    longitude: number;
    timezone?: string;
    postcodes?: string[];
    country_code?: string;
  }>;
}

interface ForecastResponse {
  daily?: {
    time?: string[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: number[];
    weathercode?: number[];
  };
}

/**
 * Public-API integration for Open-Meteo. No auth, no credentials.
 *
 * `sync()` resolves each zip in WEATHER_ZIPS to lat/lon (cached in-memory),
 * fetches a 7-day forecast, and returns one RawItem per (zip, date).
 * `normalize()` shapes each row into a UnifiedRecord<WeatherDay>.
 *
 * Persistence into `weather_daily` is handled by the sync job (see syncJob.ts)
 * so the adapter remains pure / testable.
 */
export class WeatherAdapter implements IntegrationAdapter {
  readonly id = 'weather';
  readonly kind = 'public' as const;
  readonly displayName = 'Weather';
  readonly pollIntervalSec = 86_400; // daily

  private readonly geoCache = new Map<string, ZipCoords>();

  // No auth required for Open-Meteo.
  async authenticate(_ctx: AdapterContext): Promise<void> {
    return;
  }

  /**
   * Fetch a 7-day forecast for every configured zip. Returns one RawItem per
   * (zip, date). Geocoding lookups are cached in-memory for the lifetime of
   * the adapter instance.
   */
  async sync(_ctx: AdapterContext, _since?: Date): Promise<RawItem[]> {
    const zips = readConfiguredZips();
    const items: RawItem[] = [];
    const fetchedAt = new Date();

    for (const zip of zips) {
      const coords = await this.resolveZip(zip);
      if (!coords) continue;

      const days = await this.fetchForecast(zip, coords);
      for (const day of days) {
        items.push({
          externalId: `${day.zip}:${day.date}`,
          payload: { ...day, fetchedAt } satisfies WeatherRawDay,
          receivedAt: fetchedAt,
        });
      }
    }

    return items;
  }

  normalize(raw: RawItem, _ctx: AdapterContext): UnifiedRecord[] {
    const day = raw.payload as WeatherRawDay;
    const data: WeatherDay = {
      date: day.date,
      zip: day.zip,
      highF: day.highF,
      lowF: day.lowF,
      precipitationProb: day.precipitationProb,
      summary: day.summary,
      fetchedAt: day.fetchedAt instanceof Date ? day.fetchedAt : new Date(day.fetchedAt),
    };
    return [{ type: 'weather', data }];
  }

  /** Resolve a US zip → lat/lon via Open-Meteo geocoding. Cached in-memory. */
  async resolveZip(zip: string): Promise<ZipCoords | null> {
    const cached = this.geoCache.get(zip);
    if (cached) return cached;

    try {
      const url = `${GEOCODE_URL}?name=${encodeURIComponent(zip)}&country=US&count=1&format=json`;
      const res = await fetch(url);
      if (!res.ok) {
        logger.warn({ status: res.status, zip }, 'weather: geocode HTTP error');
        return null;
      }
      const json = (await res.json()) as GeocodeResponse;
      const first = json.results?.[0];
      if (!first) {
        logger.warn({ zip }, 'weather: no geocode result');
        return null;
      }
      const coords: ZipCoords = {
        zip,
        latitude: first.latitude,
        longitude: first.longitude,
        timezone: first.timezone,
      };
      this.geoCache.set(zip, coords);
      return coords;
    } catch (err) {
      logger.warn({ zip, err: err instanceof Error ? err.message : String(err) }, 'weather: geocode failed');
      return null;
    }
  }

  /** Fetch a 7-day daily forecast and shape each day into a WeatherRawDay. */
  async fetchForecast(zip: string, coords: ZipCoords): Promise<WeatherRawDay[]> {
    const params = new URLSearchParams({
      latitude: String(coords.latitude),
      longitude: String(coords.longitude),
      daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weathercode',
      temperature_unit: 'fahrenheit',
      timezone: 'auto',
      forecast_days: '7',
    });

    try {
      const res = await fetch(`${FORECAST_URL}?${params.toString()}`);
      if (!res.ok) {
        logger.warn({ status: res.status, zip }, 'weather: forecast HTTP error');
        return [];
      }
      const json = (await res.json()) as ForecastResponse;
      const daily = json.daily;
      if (!daily?.time) return [];

      const out: WeatherRawDay[] = [];
      const fetchedAt = new Date();
      for (let i = 0; i < daily.time.length; i++) {
        const date = daily.time[i];
        if (!date) continue;
        const high = daily.temperature_2m_max?.[i];
        const low = daily.temperature_2m_min?.[i];
        const precip = daily.precipitation_probability_max?.[i] ?? 0;
        const code = daily.weathercode?.[i] ?? -1;
        if (high === undefined || low === undefined) continue;

        out.push({
          zip,
          date,
          highF: Math.round(high),
          lowF: Math.round(low),
          precipitationProb: Math.max(0, Math.min(100, Math.round(precip))),
          weatherCode: code,
          summary: summarizeWeatherCode(code),
          fetchedAt,
        });
      }
      return out;
    } catch (err) {
      logger.warn({ zip, err: err instanceof Error ? err.message : String(err) }, 'weather: forecast fetch failed');
      return [];
    }
  }
}

export const weatherAdapter = new WeatherAdapter();
