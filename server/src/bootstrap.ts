import type { Express } from 'express';
import { adapterRegistry } from './core/AdapterRegistry.js';
import { logger } from './lib/logger.js';
import { toolRegistry } from './mcp/tools/registry.js';

// Adapter + tool registrations (Wave 1)
import { register as registerGoogleCalendar } from './integrations/google/calendar/index.js';
import { register as registerGmail } from './integrations/google/gmail/index.js';
import { register as registerWeather } from './integrations/weather/index.js';
import { register as registerTelegram } from './integrations/channels/telegram/index.js';
import { register as registerTwilio } from './integrations/channels/twilio/index.js';
import { register as registerReadTools } from './mcp/tools/read/index.js';
import { register as registerWriteTools } from './mcp/tools/write/index.js';

// Routes (Wave 1)
import googleAuthRouter from './routes/auth/google.js';
import authRouter from './routes/auth.js';
import eventsRouter from './routes/events.js';
import settingsRouter from './routes/settings.js';
import telegramWebhookRouter from './routes/webhooks/telegram.js';
import twilioWebhookRouter from './routes/webhooks/twilio.js';
import googleCalendarWebhookRouter from './routes/webhooks/googleCalendar.js';
import visualizerRouter from './routes/visualizer.js';
import notesRouter from './routes/notes.js';
import alertsRouter from './routes/alerts.js';

export interface BootstrapResult {
  registeredAdapters: string[];
  registeredTools: string[];
  mountedRouters: string[];
}

interface RegistrationStep {
  name: string;
  run: () => void | Promise<void>;
}

/**
 * Wires every Wave 1 stream into the running app:
 *   - Mounts integration adapters (Google Calendar, Gmail, Weather, channels)
 *     into adapterRegistry
 *   - Mounts MCP read + write tool definitions into toolRegistry
 *   - Mounts Express routes (auth, events, OAuth callbacks, webhooks)
 *
 * Each registration step is isolated in try/catch so one missing env var
 * (e.g. TWILIO_AUTH_TOKEN unset in dev) doesn't prevent the rest of the
 * stack from coming up. Failures are logged with the step name so it's
 * obvious what to fix.
 */
function validatePublicBaseUrl(): void {
  const raw = process.env.PUBLIC_BASE_URL;
  if (!raw || raw.trim().length === 0) {
    throw new Error('PUBLIC_BASE_URL is required (used by Twilio signature validation and webhook registration)');
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`PUBLIC_BASE_URL is not a valid absolute URL: ${raw}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`PUBLIC_BASE_URL must use http(s); got ${parsed.protocol}`);
  }
}

function validateTelegramWebhookSecret(): void {
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    // Telegram isn't configured at all — skip; the adapter registration step
    // will fail soft if it's missing.
    return;
  }
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error(
      'TELEGRAM_WEBHOOK_SECRET must be set when TELEGRAM_BOT_TOKEN is configured (used to guard /webhooks/telegram/:secret)',
    );
  }
}

export async function bootstrap(app: Express): Promise<BootstrapResult> {
  validatePublicBaseUrl();
  validateTelegramWebhookSecret();

  const registrations: RegistrationStep[] = [
    // Tools FIRST — read tools claim the canonical names (e.g. list_events),
    // then integration-specific tools layer on top (e.g. create_event from
    // Calendar). Write tools register their handlers; Wave 2's Todoist will
    // override the add_task handler with two-way sync.
    { name: 'mcp:read', run: registerReadTools },
    { name: 'mcp:write', run: registerWriteTools },

    // Adapters — each registers itself + any integration-specific tools.
    { name: 'google-calendar', run: registerGoogleCalendar },
    { name: 'google-gmail', run: registerGmail },
    { name: 'weather', run: registerWeather },
    { name: 'telegram', run: registerTelegram },
    { name: 'twilio-sms', run: registerTwilio },
  ];

  for (const step of registrations) {
    try {
      await step.run();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn({ step: step.name, err: msg }, 'bootstrap: registration failed');
    }
  }

  // Routers — order matters only inasmuch as more-specific paths come before
  // catch-alls. None of these conflict.
  const routers: Array<{ name: string; mount: () => void }> = [
    { name: 'auth (passphrase)', mount: () => app.use(authRouter) },
    { name: 'auth/google (oauth)', mount: () => app.use(googleAuthRouter) },
    { name: 'api/events', mount: () => app.use(eventsRouter) },
    { name: 'api/settings', mount: () => app.use(settingsRouter) },
    { name: 'webhooks/telegram', mount: () => app.use(telegramWebhookRouter) },
    { name: 'webhooks/twilio', mount: () => app.use(twilioWebhookRouter) },
    { name: 'webhooks/google-calendar', mount: () => app.use(googleCalendarWebhookRouter) },
    { name: 'api/visualizer', mount: () => app.use(visualizerRouter) },
    { name: 'api/notes', mount: () => app.use('/api/notes', notesRouter) },
    { name: 'api/alerts', mount: () => app.use('/api/alerts', alertsRouter) },
  ];

  const mounted: string[] = [];
  for (const r of routers) {
    try {
      r.mount();
      mounted.push(r.name);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn({ router: r.name, err: msg }, 'bootstrap: router failed to mount');
    }
  }

  return {
    registeredAdapters: adapterRegistry.list().map((a) => a.id),
    registeredTools: toolRegistry.list().map((t) => t.name),
    mountedRouters: mounted,
  };
}
