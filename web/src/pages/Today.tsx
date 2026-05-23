import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { CalendarEvent, FamilyMember } from '@family-center/shared';
import { api } from '../lib/api';
import { logout } from '../lib/auth';
import { EventList } from '../components/EventList';
import { MemberPill } from '../components/MemberPill';

interface TodayResponse {
  ok: true;
  timezone: string;
  from: string;
  to: string;
  events: CalendarEvent[];
}

interface MembersResponse {
  ok: true;
  members: FamilyMember[];
}

const UNASSIGNED_KEY = '__unassigned__';

export function Today() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const todayQuery = useQuery<TodayResponse>({
    queryKey: ['events', 'today'],
    queryFn: () => api.get<TodayResponse>('/api/events/today'),
  });

  // Best-effort: a `/api/members` endpoint is not in scope of this
  // stream, so failure here is non-fatal — we still render columns
  // keyed by ownerMemberId, falling back to the id as the label.
  const membersQuery = useQuery<MembersResponse>({
    queryKey: ['members'],
    queryFn: () => api.get<MembersResponse>('/api/members'),
    retry: false,
  });

  const members = membersQuery.data?.members ?? [];
  const events = todayQuery.data?.events ?? [];
  const timezone = todayQuery.data?.timezone;

  const grouped = useMemo(() => groupEventsByMember(events, members), [events, members]);

  async function handleSignOut() {
    await logout();
    queryClient.removeQueries();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h1 className="app-title">Today</h1>
          {timezone ? <p className="app-subtitle">{formatTodayLabel(timezone)}</p> : null}
        </div>
        <button type="button" className="app-signout" onClick={handleSignOut}>
          Sign out
        </button>
      </header>

      {todayQuery.isPending ? (
        <p className="app-status">Loading today’s events…</p>
      ) : todayQuery.isError ? (
        <p className="app-status app-status-error">
          Could not load events. Check the API server.
        </p>
      ) : grouped.length === 0 ? (
        <p className="app-status">No events scheduled for today.</p>
      ) : (
        <section className="member-grid">
          {grouped.map((column) => (
            <article className="member-column" key={column.key}>
              <header className="member-column-header">
                <MemberPill name={column.name} color={column.color} />
              </header>
              <EventList
                events={column.events}
                emptyLabel="Nothing on today"
                accentColor={column.color}
                timezone={timezone}
              />
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

interface MemberColumn {
  key: string;
  name: string;
  color: string;
  events: CalendarEvent[];
}

/**
 * Bucket events into per-member columns. Events with multiple owners
 * appear in each owner's column. Events with no owners drop into a
 * shared "Unassigned" column rendered last.
 */
function groupEventsByMember(events: CalendarEvent[], members: FamilyMember[]): MemberColumn[] {
  const memberMap = new Map<string, FamilyMember>();
  for (const m of members) memberMap.set(m.id, m);

  const buckets = new Map<string, CalendarEvent[]>();
  for (const ev of events) {
    const owners = Array.isArray(ev.ownerMemberIds) ? ev.ownerMemberIds : [];
    if (owners.length === 0) {
      const list = buckets.get(UNASSIGNED_KEY) ?? [];
      list.push(ev);
      buckets.set(UNASSIGNED_KEY, list);
      continue;
    }
    for (const id of owners) {
      const list = buckets.get(id) ?? [];
      list.push(ev);
      buckets.set(id, list);
    }
  }

  const columns: MemberColumn[] = [];
  // First: every known family member, in `members` order, even if they
  // have no events today (so empty columns still render).
  for (const m of members) {
    columns.push({
      key: m.id,
      name: m.name,
      color: m.color,
      events: buckets.get(m.id) ?? [],
    });
    buckets.delete(m.id);
  }
  // Then: any owner ids that the members API didn't return (e.g.
  // members endpoint not yet implemented). Use the id as a fallback
  // label and a neutral color.
  for (const [id, list] of buckets) {
    if (id === UNASSIGNED_KEY) continue;
    columns.push({
      key: id,
      name: id,
      color: '#888888',
      events: list,
    });
  }
  // Finally: unassigned events.
  const unassigned = buckets.get(UNASSIGNED_KEY);
  if (unassigned && unassigned.length > 0) {
    columns.push({
      key: UNASSIGNED_KEY,
      name: 'Family',
      color: '#475569',
      events: unassigned,
    });
  }
  // Sort each bucket by start time (the API already sorts, but
  // defensive sort here in case ordering changes upstream).
  for (const col of columns) {
    col.events.sort((a, b) => toMs(a.startTs) - toMs(b.startTs));
  }
  return columns;
}

function toMs(value: Date | string | number | null | undefined): number {
  if (value == null) return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  const t = Date.parse(String(value));
  return Number.isNaN(t) ? 0 : t;
}

function formatTodayLabel(timezone: string): string {
  const fmt = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: timezone,
  });
  return fmt.format(new Date());
}
