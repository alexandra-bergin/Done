export type EventKind =
  | 'calendar'
  | 'sports'
  | 'school'
  | 'party'
  | 'medical'
  | 'travel'
  | 'household'
  | 'other';

export interface CalendarEvent {
  id: string;
  sourceIntegrationId: string;
  sourceExternalId: string;
  title: string;
  description: string | null;
  startTs: Date;
  endTs: Date | null;
  allDay: boolean;
  location: string | null;
  ownerMemberIds: string[];
  kind: EventKind;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export type TaskStatus = 'open' | 'done' | 'snoozed';

export interface Task {
  id: string;
  title: string;
  description: string | null;
  dueTs: Date | null;
  assigneeMemberId: string | null;
  status: TaskStatus;
  sourceIntegrationId: string | null;
  sourceExternalId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RsvpStatus = 'pending' | 'yes' | 'no' | 'maybe';

export interface Invitation {
  id: string;
  inboxItemId: string;
  host: string | null;
  partyForKidId: string | null;
  eventTs: Date | null;
  location: string | null;
  rsvpUrl: string | null;
  rsvpStatus: RsvpStatus;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface EmailMessage {
  id: string;
  gmailMessageId: string;
  threadId: string;
  receivedAt: Date;
  from: string;
  to: string[];
  subject: string;
  bodyText: string | null;
  bodyHtml: string | null;
  labels: string[];
  parsedAt: Date | null;
  classification: string | null;
}

export interface WeatherDay {
  date: string;
  zip: string;
  highF: number;
  lowF: number;
  precipitationProb: number;
  summary: string;
  fetchedAt: Date;
}
