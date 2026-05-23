import type { IntegrationAdapter } from './IntegrationAdapter.js';
import type { ChannelAdapter } from './ChannelAdapter.js';

class AdapterRegistryImpl {
  private adapters = new Map<string, IntegrationAdapter>();

  register(adapter: IntegrationAdapter): void {
    if (this.adapters.has(adapter.id)) {
      throw new Error(`Adapter ${adapter.id} already registered`);
    }
    this.adapters.set(adapter.id, adapter);
  }

  get(id: string): IntegrationAdapter | undefined {
    return this.adapters.get(id);
  }

  getChannel(id: string): ChannelAdapter | undefined {
    const a = this.adapters.get(id);
    return a?.kind === 'channel' ? (a as ChannelAdapter) : undefined;
  }

  list(): IntegrationAdapter[] {
    return [...this.adapters.values()];
  }

  listChannels(): ChannelAdapter[] {
    return this.list().filter((a): a is ChannelAdapter => a.kind === 'channel');
  }
}

export const adapterRegistry = new AdapterRegistryImpl();
