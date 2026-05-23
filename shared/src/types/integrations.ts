export type IntegrationKind = 'oauth' | 'apikey' | 'email-derived' | 'public' | 'channel';

export type IntegrationStatus =
  | 'pending'
  | 'active'
  | 'reauth_required'
  | 'error'
  | 'disabled';

export interface Integration {
  id: string;
  adapterId: string;
  ownerMemberId: string | null;
  status: IntegrationStatus;
  config: Record<string, unknown>;
  lastSyncAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Credentials {
  integrationId: string;
  encryptedBlob: string;
  iv: string;
  expiresAt: Date | null;
  updatedAt: Date;
}

export interface RawItem {
  externalId: string;
  payload: unknown;
  receivedAt: Date;
}

export type UnifiedRecord =
  | { type: 'event'; data: import('./events.js').CalendarEvent }
  | { type: 'task'; data: import('./events.js').Task }
  | { type: 'invitation'; data: import('./events.js').Invitation }
  | { type: 'email'; data: import('./events.js').EmailMessage }
  | { type: 'weather'; data: import('./events.js').WeatherDay };
