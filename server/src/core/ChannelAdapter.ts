import type { ChatTurn } from '@family-center/shared';
import type { Request } from 'express';
import type { IntegrationAdapter } from './IntegrationAdapter.js';

export interface OutboundOptions {
  replyToMessageId?: string;
}

export interface ChannelAdapter extends IntegrationAdapter {
  readonly kind: 'channel';

  verifyInbound(req: Request): Promise<ChatTurn>;
  send(externalId: string, message: string, opts?: OutboundOptions): Promise<void>;
}
