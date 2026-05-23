import type {
  IntegrationKind,
  RawItem,
  UnifiedRecord,
} from '@family-center/shared';

export interface AdapterContext {
  integrationId: string;
  ownerMemberId: string | null;
  config: Record<string, unknown>;
  getCredentials: () => Promise<Record<string, unknown>>;
  setCredentials: (next: Record<string, unknown>) => Promise<void>;
}

export interface IntegrationAdapter {
  readonly id: string;
  readonly kind: IntegrationKind;
  readonly displayName: string;
  readonly pollIntervalSec: number;

  authenticate(ctx: AdapterContext): Promise<void>;
  sync(ctx: AdapterContext, since?: Date): Promise<RawItem[]>;
  normalize(raw: RawItem, ctx: AdapterContext): UnifiedRecord[];
}
