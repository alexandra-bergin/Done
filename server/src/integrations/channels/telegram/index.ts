import { adapterRegistry } from '../../../core/AdapterRegistry.js';
import { telegramChannel, TelegramChannel } from './TelegramChannel.js';

export { TelegramChannel, telegramChannel };

/**
 * Wire the Telegram channel into the running app. Called from
 * `server/src/bootstrap.ts` once Wave 1 streams have landed.
 *
 * Registers the singleton `telegramChannel` adapter with the
 * `adapterRegistry` so the dispatcher can resolve `turn.channel === 'telegram'`
 * back to a `ChannelAdapter` for outbound replies.
 *
 * The webhook route (`server/src/routes/webhooks/telegram.ts`) is mounted
 * separately by the orchestrator.
 */
export function register(): void {
  adapterRegistry.register(telegramChannel);
}
