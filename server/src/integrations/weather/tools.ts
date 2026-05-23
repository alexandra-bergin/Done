import { and, asc, between, eq } from 'drizzle-orm';
import { z } from 'zod';
import type {
  ToolContext,
  ToolDefinition,
  WeatherDay,
} from '@family-center/shared';
import { getDb, schema } from '../../db/client.js';
import { toolRegistry } from '../../mcp/tools/registry.js';
import { readConfiguredZips } from './adapter.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const dateString = z
  .string()
  .regex(DATE_RE, 'Date must be YYYY-MM-DD');

/** Format a Date as a YYYY-MM-DD string in UTC. */
function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Default `to` date = today + 7 days, in UTC. */
function defaultToDate(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 7);
  return toIsoDate(d);
}

export const getWeatherInputSchema = z.object({
  from: dateString.optional(),
  to: dateString.optional(),
  zip: z.string().min(1).optional(),
});

export type GetWeatherInput = z.infer<typeof getWeatherInputSchema>;

export interface GetWeatherOutput {
  days: WeatherDay[];
}

/**
 * Read tool: return cached weather days from `weather_daily` filtered by zip
 * and date range. Defaults: zip = first WEATHER_ZIPS entry, from = today,
 * to = today + 7. Pure read — no confirmation required.
 *
 * The Zod schema is re-applied here defensively so MCP clients passing raw
 * arguments still get validated.
 */
export async function getWeather(
  rawInput: GetWeatherInput,
  _ctx: ToolContext,
): Promise<GetWeatherOutput> {
  const input = getWeatherInputSchema.parse((rawInput as unknown) ?? {});
  const zips = readConfiguredZips();
  const fallbackZip = zips[0] ?? '10001';
  const zip = input.zip ?? fallbackZip;
  const from = input.from ?? toIsoDate(new Date());
  const to = input.to ?? defaultToDate();

  const db = getDb();
  const rows = await db
    .select()
    .from(schema.weatherDaily)
    .where(
      and(
        eq(schema.weatherDaily.zip, zip),
        between(schema.weatherDaily.date, from, to),
      ),
    )
    .orderBy(asc(schema.weatherDaily.date));

  const days: WeatherDay[] = rows.map((r) => ({
    date: r.date,
    zip: r.zip,
    highF: r.highF,
    lowF: r.lowF,
    precipitationProb: r.precipitationProb,
    summary: r.summary,
    fetchedAt: r.fetchedAt,
  }));

  return { days };
}

export const getWeatherTool: ToolDefinition<GetWeatherInput, GetWeatherOutput> = {
  name: 'get_weather',
  description:
    'Return the cached daily weather forecast for a date range. Defaults to the next 7 days for the household zip.',
  kind: 'read',
  requiresConfirmation: false,
  inputSchema: getWeatherInputSchema,
  handler: getWeather,
};

/** Register the weather tool into the shared registry. Idempotent-ish: throws on duplicate by design. */
export function registerWeatherTools(): void {
  toolRegistry.register(getWeatherTool as unknown as ToolDefinition);
}
