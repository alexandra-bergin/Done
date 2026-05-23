import { adapterRegistry } from '../../core/AdapterRegistry.js';
import { weatherAdapter } from './adapter.js';
import { registerWeatherTools } from './tools.js';

export { WeatherAdapter, weatherAdapter, summarizeWeatherCode, readConfiguredZips } from './adapter.js';
export { runWeatherSync, WEATHER_CRON } from './syncJob.js';
export {
  getWeather,
  getWeatherTool,
  getWeatherInputSchema,
  registerWeatherTools,
} from './tools.js';
export type { GetWeatherInput, GetWeatherOutput } from './tools.js';
export type { WeatherSyncResult } from './syncJob.js';

/**
 * Wire the Weather integration into the running app. Called from
 * `server/src/bootstrap.ts` once Wave 1 streams have landed.
 *
 * - Registers the public Open-Meteo adapter with the AdapterRegistry.
 * - Registers `get_weather` into the shared tool registry (consumed by both
 *   the chat agent and the MCP server).
 *
 * Cron scheduling for the daily sync is owned by `server/src/jobs/` — this
 * module simply exports `runWeatherSync` and `WEATHER_CRON` for that scheduler
 * to consume.
 */
export function register(): void {
  adapterRegistry.register(weatherAdapter);
  registerWeatherTools();
}
