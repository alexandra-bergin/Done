import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, Link } from 'react-router-dom';
import type { CalendarEvent, FamilyMember } from '@family-center/shared';
import { api } from '../lib/api';
import { logout } from '../lib/auth';
import { EventList } from '../components/EventList';
import { MemberPill } from '../components/MemberPill';
import { Bell, X } from 'lucide-react';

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

interface Alert {
  id: string;
  kind: 'conflict' | 'rsvp_deadline' | 'travel_time' | 'gear_needed' | 'soft' | 'note_tag';
  severity: 'info' | 'warn' | 'urgent';
  title: string;
  body: string;
  affectedMemberIds: string[];
  dismissedAt: string | null;
  createdAt: string;
}

interface AlertsResponse {
  ok: boolean;
  alerts: Alert[];
}

const UNASSIGNED_KEY = '__unassigned__';

export function Today() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const todayQuery = useQuery<TodayResponse>({
    queryKey: ['events', 'today'],
    queryFn: () => api.get<TodayResponse>('/api/events/today'),
  });

  // Query the settings members endpoint to retrieve the allowlisted family members
  const membersQuery = useQuery<MembersResponse>({
    queryKey: ['members'],
    queryFn: () => api.get<MembersResponse>('/api/settings/members'),
    retry: false,
  });

  // Query active alerts/notifications
  const alertsQuery = useQuery<AlertsResponse>({
    queryKey: ['alerts'],
    queryFn: () => api.get<AlertsResponse>('/api/alerts'),
  });

  // Mutation to dismiss an alert
  const dismissAlertMutation = useMutation({
    mutationFn: (id: string) => api.post(`/api/alerts/${id}/dismiss`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
    },
    onError: (err) => {
      console.error('Dismiss alert failed', err);
    },
  });

  const members = membersQuery.data?.members ?? [];
  const events = todayQuery.data?.events ?? [];
  const timezone = todayQuery.data?.timezone;
  const activeAlerts = alertsQuery.data?.alerts ?? [];

  const grouped = useMemo(() => groupEventsByMember(events, members), [events, members]);

  async function handleSignOut() {
    await logout();
    queryClient.removeQueries();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell flex flex-col gap-6">
      <header className="app-header">
        <div>
          <h1 className="app-title text-glow">Today</h1>
          {timezone ? <p className="app-subtitle">{formatTodayLabel(timezone)}</p> : null}
        </div>
        <div className="flex gap-2">
          <Link to="/notes" className="no-underline">
            <button
              type="button"
              className="app-signout bg-card border border-border rounded-lg px-4 py-2 hover:bg-muted font-semibold text-foreground text-sm transition-colors shadow-sm"
            >
              Notes
            </button>
          </Link>
          <button type="button" className="app-signout" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      </header>

      {/* Active Alerts Banner */}
      {activeAlerts.length > 0 && (
        <section className="bg-card border border-border rounded-xl p-4 flex flex-col gap-2.5 shadow-sm transition-colors">
          <h2 className="m-0 text-sm font-heading font-bold text-foreground flex items-center gap-1.5 border-b border-border/60 pb-1.5">
            <Bell className="w-4 h-4 text-primary animate-bounce" style={{ animationDuration: '3s' }} /> Active Notifications ({activeAlerts.length})
          </h2>
          <div className="flex flex-col gap-2 max-h-[200px] overflow-y-auto">
            {activeAlerts.map((alert) => (
              <div
                key={alert.id}
                className="flex items-center justify-between gap-4 p-3 border border-border/40 rounded-lg bg-background/50 hover:bg-background/80 transition-colors shadow-xs"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-bold text-foreground">{alert.title}</span>
                  <span className="text-xs text-muted-foreground">{alert.body}</span>
                </div>
                <button
                  type="button"
                  onClick={() => dismissAlertMutation.mutate(alert.id)}
                  disabled={dismissAlertMutation.isPending}
                  className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded hover:bg-muted"
                  title="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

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
    const owners = ev.ownerMemberIds;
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
