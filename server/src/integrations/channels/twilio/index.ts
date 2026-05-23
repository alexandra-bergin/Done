import { adapterRegistry } from '../../../core/AdapterRegistry.js';
import { twilioSmsChannel } from './TwilioSmsChannel.js';

export {
  TwilioSmsChannel,
  TwilioSignatureError,
  twilioSmsChannel,
  chunkSms,
} from './TwilioSmsChannel.js';

/**
 * Wire the Twilio SMS channel into the running app. Called from
 * `server/src/bootstrap.ts` (Wave 1 wire-up) once parallel streams have landed.
 *
 * Registers the singleton {@link twilioSmsChannel} into the AdapterRegistry
 * under id `'sms'` so that inbound `ChatTurn{channel:'sms'}` instances resolve
 * back to this adapter for outbound replies.
 *
 * Webhook mounting (POST /webhooks/twilio/sms) lives in
 * `server/src/routes/webhooks/twilio.ts`; bootstrap mounts that router
 * separately so the registry stays a pure DI container.
 */
export function register(): void {
  adapterRegistry.register(twilioSmsChannel);
}
