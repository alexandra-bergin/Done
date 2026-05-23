import type { CalendarEvent } from '@family-center/shared';

/**
 * Presentational list of events for one timeline column. Receives an
 * already-filtered + sorted slice of events and renders them as cards.
 *
 * Stays presentational — no fetching, no auth, no grouping. The Today
 * page does the grouping and passes the relevant events down per
 * column.
 */
export interface EventListProps {
  events: CalendarEvent[];
  emptyLabel?: string;
  /** Member color used to tint event cards in this column. */
  accentColor?: string;
  timezone?: string;
}

export function EventList({
  events,
  emptyLabel = 'Nothing on today',
  accentColor,
  timezone,
}: EventListProps) {
  if (events.length === 0) {
    return <p className="event-empty">{emptyLabel}</p>;
  }
  return (
    <ol className="event-list">
      {events.map((ev) => (
        <li key={ev.id} className="event-card" style={accentColor ? { borderLeftColor: accentColor } : undefined}>
          <div className="event-time">{formatEventTime(ev, timezone)}</div>
          <div className="event-title">{ev.title}</div>
          {ev.location ? <div className="event-location">{ev.location}</div> : null}
          {ev.kind && ev.kind !== 'calendar' ? (
            <div className="event-kind">{ev.kind}</div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function formatEventTime(ev: CalendarEvent, timezone?: string): string {
  if (ev.allDay) return 'All day';
  const start = toDate(ev.startTs);
  if (!start) return '';
  const end = toDate(ev.endTs);
  const opts: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone,
  };
  const fmt = new Intl.DateTimeFormat(undefined, opts);
  if (!end) return fmt.format(start);
  return `${fmt.format(start)} – ${fmt.format(end)}`;
}

function toDate(value: Date | string | number | null | undefined): Date | null {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const t = typeof value === 'number' ? value : Date.parse(String(value));
  if (Number.isNaN(t)) return null;
  return new Date(t);
}
