export type AlertKind =
  | 'conflict'
  | 'rsvp_deadline'
  | 'travel_time'
  | 'gear_needed'
  | 'soft';

export type AlertSeverity = 'info' | 'warn' | 'urgent';

export interface Alert {
  id: string;
  kind: AlertKind;
  severity: AlertSeverity;
  title: string;
  body: string;
  affectedMemberIds: string[];
  relatedEventIds: string[];
  payload: Record<string, unknown>;
  dismissedAt: Date | null;
  snoozedUntil: Date | null;
  createdAt: Date;
}

export interface Digest {
  id: string;
  weekStart: string;
  markdown: string;
  generatedAt: Date;
  sentAt: Date | null;
  inputTokens: number;
  outputTokens: number;
}
