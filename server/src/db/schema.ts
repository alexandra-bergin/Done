import { sqliteTable, text, integer, uniqueIndex, index } from 'drizzle-orm/sqlite-core';

const ts = (name: string) => integer(name, { mode: 'timestamp' });
const json = (name: string) => text(name, { mode: 'json' });

export const familyMembers = sqliteTable('family_members', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  role: text('role', { enum: ['parent', 'kid'] }).notNull(),
  color: text('color').notNull().default('#888888'),
  dob: text('dob'),
  createdAt: ts('created_at').notNull(),
});

export const households = sqliteTable('households', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  timezone: text('timezone').notNull().default('America/New_York'),
  zip: text('zip'),
  createdAt: ts('created_at').notNull(),
});

export const integrations = sqliteTable(
  'integrations',
  {
    id: text('id').primaryKey(),
    adapterId: text('adapter_id').notNull(),
    ownerMemberId: text('owner_member_id').references(() => familyMembers.id),
    status: text('status', {
      enum: ['pending', 'active', 'reauth_required', 'error', 'disabled'],
    }).notNull().default('pending'),
    config: json('config').$type<Record<string, unknown>>().notNull().default({}),
    lastSyncAt: ts('last_sync_at'),
    lastError: text('last_error'),
    createdAt: ts('created_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => ({
    adapterOwnerIdx: uniqueIndex('integ_adapter_owner_idx').on(t.adapterId, t.ownerMemberId),
  }),
);

export const credentials = sqliteTable('credentials', {
  integrationId: text('integration_id').primaryKey().references(() => integrations.id, { onDelete: 'cascade' }),
  encryptedBlob: text('encrypted_blob').notNull(),
  iv: text('iv').notNull(),
  expiresAt: ts('expires_at'),
  updatedAt: ts('updated_at').notNull(),
});

export const events = sqliteTable(
  'events',
  {
    id: text('id').primaryKey(),
    sourceIntegrationId: text('source_integration_id').notNull().references(() => integrations.id, { onDelete: 'cascade' }),
    sourceExternalId: text('source_external_id').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    startTs: ts('start_ts').notNull(),
    endTs: ts('end_ts'),
    allDay: integer('all_day', { mode: 'boolean' }).notNull().default(false),
    location: text('location'),
    ownerMemberIds: json('owner_member_ids').$type<string[]>().notNull().default([]),
    kind: text('kind', {
      enum: ['calendar', 'sports', 'school', 'party', 'medical', 'travel', 'household', 'other'],
    }).notNull().default('calendar'),
    metadata: json('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: ts('created_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => ({
    sourceUnique: uniqueIndex('events_source_unique').on(t.sourceIntegrationId, t.sourceExternalId),
    startIdx: index('events_start_idx').on(t.startTs),
  }),
);

export const tasks = sqliteTable('tasks', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description'),
  dueTs: ts('due_ts'),
  assigneeMemberId: text('assignee_member_id').references(() => familyMembers.id),
  status: text('status', { enum: ['open', 'done', 'snoozed'] }).notNull().default('open'),
  sourceIntegrationId: text('source_integration_id').references(() => integrations.id, { onDelete: 'set null' }),
  sourceExternalId: text('source_external_id'),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const emailMessages = sqliteTable(
  'email_messages',
  {
    id: text('id').primaryKey(),
    integrationId: text('integration_id').notNull().references(() => integrations.id, { onDelete: 'cascade' }),
    gmailMessageId: text('gmail_message_id').notNull(),
    threadId: text('thread_id').notNull(),
    receivedAt: ts('received_at').notNull(),
    fromAddr: text('from_addr').notNull(),
    toAddrs: json('to_addrs').$type<string[]>().notNull().default([]),
    subject: text('subject').notNull().default(''),
    bodyText: text('body_text'),
    bodyHtml: text('body_html'),
    labels: json('labels').$type<string[]>().notNull().default([]),
    parsedAt: ts('parsed_at'),
    classification: text('classification'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => ({
    gmailIdUnique: uniqueIndex('email_gmail_id_unique').on(t.integrationId, t.gmailMessageId),
    receivedIdx: index('email_received_idx').on(t.receivedAt),
  }),
);

export const inboxItems = sqliteTable('inbox_items', {
  id: text('id').primaryKey(),
  source: text('source', { enum: ['gmail', 'sms', 'whatsapp', 'manual'] }).notNull(),
  emailMessageId: text('email_message_id').references(() => emailMessages.id, { onDelete: 'cascade' }),
  receivedAt: ts('received_at').notNull(),
  sender: text('sender'),
  subject: text('subject'),
  body: text('body'),
  rawUri: text('raw_uri'),
  processed: integer('processed', { mode: 'boolean' }).notNull().default(false),
  classification: text('classification'),
  createdAt: ts('created_at').notNull(),
});

export const invitations = sqliteTable('invitations', {
  id: text('id').primaryKey(),
  inboxItemId: text('inbox_item_id').notNull().references(() => inboxItems.id, { onDelete: 'cascade' }),
  host: text('host'),
  partyForKidId: text('party_for_kid_id').references(() => familyMembers.id),
  eventTs: ts('event_ts'),
  location: text('location'),
  rsvpUrl: text('rsvp_url'),
  rsvpStatus: text('rsvp_status', { enum: ['pending', 'yes', 'no', 'maybe'] }).notNull().default('pending'),
  metadata: json('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: ts('created_at').notNull(),
});

export const weatherDaily = sqliteTable(
  'weather_daily',
  {
    id: text('id').primaryKey(),
    zip: text('zip').notNull(),
    date: text('date').notNull(),
    highF: integer('high_f').notNull(),
    lowF: integer('low_f').notNull(),
    precipitationProb: integer('precipitation_prob').notNull(),
    summary: text('summary').notNull(),
    fetchedAt: ts('fetched_at').notNull(),
  },
  (t) => ({
    zipDateUnique: uniqueIndex('weather_zip_date_unique').on(t.zip, t.date),
  }),
);

export const alerts = sqliteTable('alerts', {
  id: text('id').primaryKey(),
  kind: text('kind', {
    enum: ['conflict', 'rsvp_deadline', 'travel_time', 'gear_needed', 'soft', 'note_tag'],
  }).notNull(),
  severity: text('severity', { enum: ['info', 'warn', 'urgent'] }).notNull().default('info'),
  title: text('title').notNull(),
  body: text('body').notNull(),
  affectedMemberIds: json('affected_member_ids').$type<string[]>().notNull().default([]),
  relatedEventIds: json('related_event_ids').$type<string[]>().notNull().default([]),
  payload: json('payload').$type<Record<string, unknown>>().notNull().default({}),
  dismissedAt: ts('dismissed_at'),
  snoozedUntil: ts('snoozed_until'),
  createdAt: ts('created_at').notNull(),
});

export const digests = sqliteTable('digests', {
  id: text('id').primaryKey(),
  weekStart: text('week_start').notNull(),
  markdown: text('markdown').notNull(),
  generatedAt: ts('generated_at').notNull(),
  sentAt: ts('sent_at'),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
});

export const memberChannels = sqliteTable(
  'member_channels',
  {
    id: text('id').primaryKey(),
    familyMemberId: text('family_member_id').notNull().references(() => familyMembers.id, { onDelete: 'cascade' }),
    channel: text('channel', { enum: ['telegram', 'sms', 'whatsapp'] }).notNull(),
    externalId: text('external_id').notNull(),
    displayName: text('display_name'),
    allowlistedAt: ts('allowlisted_at').notNull(),
    allowlistedBy: text('allowlisted_by').references(() => familyMembers.id),
    revokedAt: ts('revoked_at'),
  },
  (t) => ({
    channelExternalUnique: uniqueIndex('member_channels_unique').on(t.channel, t.externalId),
  }),
);

export const chatSessions = sqliteTable('chat_sessions', {
  id: text('id').primaryKey(),
  channel: text('channel', { enum: ['telegram', 'sms', 'whatsapp'] }).notNull(),
  externalId: text('external_id').notNull(),
  familyMemberId: text('family_member_id').references(() => familyMembers.id),
  startedAt: ts('started_at').notNull(),
  lastTurnAt: ts('last_turn_at').notNull(),
});

export const chatTurns = sqliteTable(
  'chat_turns',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id').notNull().references(() => chatSessions.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['user', 'assistant', 'tool'] }).notNull(),
    text: text('text'),
    toolCalls: json('tool_calls').$type<unknown[]>(),
    toolResults: json('tool_results').$type<unknown[]>(),
    channelMessageId: text('channel_message_id'),
    createdAt: ts('created_at').notNull(),
    latencyMs: integer('latency_ms'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
  },
  (t) => ({
    sessionIdx: index('chat_turns_session_idx').on(t.sessionId, t.createdAt),
  }),
);

export const pendingConfirmations = sqliteTable('pending_confirmations', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull().references(() => chatSessions.id, { onDelete: 'cascade' }),
  toolName: text('tool_name').notNull(),
  toolInput: json('tool_input').$type<Record<string, unknown>>().notNull(),
  expiresAt: ts('expires_at').notNull(),
  createdAt: ts('created_at').notNull(),
});

export const notes = sqliteTable('notes', {
  id: text('id').primaryKey(),
  authorId: text('author_id').notNull().references(() => familyMembers.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  content: text('content').notNull(),
  taggedMemberIds: json('tagged_member_ids').$type<string[]>().notNull().default([]),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export type Schema = {
  familyMembers: typeof familyMembers;
  households: typeof households;
  integrations: typeof integrations;
  credentials: typeof credentials;
  events: typeof events;
  tasks: typeof tasks;
  emailMessages: typeof emailMessages;
  inboxItems: typeof inboxItems;
  invitations: typeof invitations;
  weatherDaily: typeof weatherDaily;
  alerts: typeof alerts;
  notes: typeof notes;
  digests: typeof digests;
  memberChannels: typeof memberChannels;
  chatSessions: typeof chatSessions;
  chatTurns: typeof chatTurns;
  pendingConfirmations: typeof pendingConfirmations;
};
