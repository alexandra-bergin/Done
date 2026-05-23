import { adapterRegistry } from '../../../core/AdapterRegistry.js';
import { googleCalendarAdapter } from './adapter.js';
import { registerCalendarTools } from './tools.js';

export {
  GoogleCalendarAdapter,
  googleCalendarAdapter,
  GOOGLE_CALENDAR_ADAPTER_ID,
} from './adapter.js';
export {
  syncGoogleCalendarIntegration,
  syncAllGoogleCalendars,
  type SyncResult,
} from './syncJob.js';
export {
  listEventsTool,
  createEventTool,
  registerCalendarTools,
  type ListEventsInput,
  type CreateEventInput,
} from './tools.js';

/**
 * Wire the Google Calendar adapter and its tools into the global
 * registries. Called once during bootstrap; calling it twice will
 * throw because the underlying registries reject duplicates.
 */
export function register(): void {
  adapterRegistry.register(googleCalendarAdapter);
  registerCalendarTools();
}
