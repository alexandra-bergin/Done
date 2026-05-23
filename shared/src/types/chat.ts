export type ChannelId = 'telegram' | 'sms' | 'whatsapp';

export interface Attachment {
  kind: 'image' | 'file' | 'audio';
  url: string;
  mimeType: string | null;
  sizeBytes: number | null;
}

export interface ChatTurn {
  channel: ChannelId;
  channelMessageId: string;
  fromExternalId: string;
  familyMemberId: string | null;
  text: string;
  attachments?: Attachment[];
  receivedAt: Date;
}

export type ChatRole = 'user' | 'assistant' | 'tool';

export interface ChatTurnRecord {
  id: string;
  sessionId: string;
  role: ChatRole;
  text: string | null;
  toolCalls: unknown[] | null;
  toolResults: unknown[] | null;
  channelMessageId: string | null;
  createdAt: Date;
  latencyMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface ChatSession {
  id: string;
  channel: ChannelId;
  externalId: string;
  familyMemberId: string | null;
  startedAt: Date;
  lastTurnAt: Date;
}

export interface MemberChannel {
  id: string;
  familyMemberId: string;
  channel: ChannelId;
  externalId: string;
  displayName: string | null;
  allowlistedAt: Date;
  allowlistedBy: string | null;
  revokedAt: Date | null;
}

export interface PendingConfirmation {
  id: string;
  sessionId: string;
  toolName: string;
  toolInput: Record<string, unknown>;
  expiresAt: Date;
  createdAt: Date;
}
