import { Router, type Request, type Response } from 'express';
import { and, asc, gte, lt } from 'drizzle-orm';
import { requirePassphrase } from '../auth/passphrase.js';
import { getDb } from '../db/client.js';
import { events as eventsTable, households as householdsTable } from '../db/schema.js';

/**
 * Routes for reading the unified `events` table.
 *
 *   GET /api/events/today                 -> events that fall within the
 *                                            household's local "today"
 *                                            window (timezone-correct).
 *   GET /api/events?from=&to=&member_id=  -> events in [from, to), with
 *                                            optional member_id filter
 *                                            (matches `ownerMemberIds`).
 *
 * Both routes require a valid session cookie via `requirePassphrase`.
 * Output is the row shape of the `events` table — the frontend already
 * understands `startTs`/`endTs`/`ownerMemberIds`.
 */

const DEFAULT_TIMEZONE = 'America/New_York';
const MAX_LIMIT = 200;

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET ?? process.env.HOUSEHOLD_PASSPHRASE;
  if (!secret) {
    throw new Error(
      'SESSION_SECRET (or HOUSEHOLD_PASSPHRASE fallback) must be set to verify sessions',
    );
  }
  return secret;
}

async function getHouseholdTimezone(): Promise<string> {
  try {
    const db = getDb();
    const rows = await db.select().from(householdsTable).limit(1);
    const tz = rows[0]?.timezone;
    if (typeof tz === 'string' && tz.length > 0) return tz;
  } catch {
    // fall through to default
  }
  return DEFAULT_TIMEZONE;
}

/**
 * Compute the UTC timestamps that bound the local-date "today" in
 * `timezone`. We use Intl.DateTimeFormat to extract the wall-clock
 * y/m/d/h/m/s as it would render in `timezone` for the given UTC
 * `now`, then subtract the resulting tz offset to land on the local
 * midnight as a UTC instant.
 *
 * Returns [startOfTodayUtc, startOfTomorrowUtc).
 */
export function localDayBoundsUtc(now: Date, timezone: string): { start: Date; end: Date } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0';
  const y = Number(get('year'));
  const m = Number(get('month'));
  const d = Number(get('day'));
  let h = Number(get('hour'));
  // Intl renders 24 in some locales when the wall clock crosses midnight;
  // normalize to 0..23.
  if (h === 24) h = 0;
  const mi = Number(get('minute'));
  const s = Number(get('second'));

  // The wall-clock as a UTC instant minus `now` gives the offset of the
  // target tz from UTC at this moment.
  const wallAsUtc = Date.UTC(y, m - 1, d, h, mi, s);
  const offsetMs = wallAsUtc - now.getTime();

  // Local midnight (today, in timezone), expressed as a UTC instant:
  const localMidnightUtc = Date.UTC(y, m - 1, d, 0, 0, 0) - offsetMs;
  const localTomorrowUtc = localMidnightUtc + 24 * 60 * 60 * 1000;

  return { start: new Date(localMidnightUtc), end: new Date(localTomorrowUtc) };
}

function parseIsoDate(input: unknown): Date | null {
  if (typeof input !== 'string' || input.length === 0) return null;
  const t = Date.parse(input);
  if (Number.isNaN(t)) return null;
  return new Date(t);
}

const router: Router = Router();

// Auth middleware applied to every route in this router.
router.use((req, res, next) => {
  let secret: string;
  try {
    secret = getSessionSecret();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'auth_misconfigured', message });
    return;
  }
  return requirePassphrase(secret)(req, res, next);
});

/**
 * GET /api/events/today
 *
 * Returns events whose `startTs` lies within the local-date "today" of
 * the household timezone (defaulting to America/New_York if no
 * household row exists). Ordered ascending by start time.
 */
router.get('/api/events/today', async (_req: Request, res: Response) => {
  try {
    const timezone = await getHouseholdTimezone();
    const { start, end } = localDayBoundsUtc(new Date(), timezone);

    const db = getDb();
    const rows = await db
      .select()
      .from(eventsTable)
      .where(and(gte(eventsTable.startTs, start), lt(eventsTable.startTs, end)))
      .orderBy(asc(eventsTable.startTs))
      .limit(MAX_LIMIT);

    res.json({
      ok: true,
      timezone,
      from: start.toISOString(),
      to: end.toISOString(),
      events: rows,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'events_today_failed', message });
  }
});

/**
 * GET /api/events?from=&to=&member_id=
 *
 *   from        ISO timestamp (inclusive). Default: now.
 *   to          ISO timestamp (exclusive). Default: from + 7 days.
 *   member_id   optional family_member.id; filters to events whose
 *               `ownerMemberIds` JSON array contains this id.
 *
 * Limited to 200 rows, ordered ascending by `startTs`.
 */
router.get('/api/events', async (req: Request, res: Response) => {
  try {
    const fromParam = parseIsoDate(req.query.from);
    const toParam = parseIsoDate(req.query.to);
    const memberId =
      typeof req.query.member_id === 'string' && req.query.member_id.length > 0
        ? (req.query.member_id as string)
        : null;

    const start = fromParam ?? new Date();
    const end = toParam ?? new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
    if (end <= start) {
      res.status(400).json({ error: 'invalid_range', message: 'to must be greater than from' });
      return;
    }

    const db = getDb();
    const rows = await db
      .select()
      .from(eventsTable)
      .where(and(gte(eventsTable.startTs, start), lt(eventsTable.startTs, end)))
      .orderBy(asc(eventsTable.startTs))
      .limit(MAX_LIMIT);

    // Drizzle returns ownerMemberIds as a parsed JSON array. Filtering
    // in JS is correct and portable across SQLite/Postgres.
    const filtered = memberId
      ? rows.filter((r) => Array.isArray(r.ownerMemberIds) && r.ownerMemberIds.includes(memberId))
      : rows;

    res.json({
      ok: true,
      from: start.toISOString(),
      to: end.toISOString(),
      memberId,
      events: filtered,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'events_query_failed', message });
  }
});

export default router;
