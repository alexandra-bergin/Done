import { adapterRegistry } from '../../../core/AdapterRegistry.js';
import { GmailAdapter } from './adapter.js';

export { GmailAdapter } from './adapter.js';
export { syncGmail } from './syncJob.js';

/**
 * Register the Gmail integration adapter into the global registry.
 *
 * Gmail is a read-only fetcher in Wave 1 — it does NOT register any
 * MCP tools. Wave 2 introduces the invitation-parser pipeline and the
 * read-side query tools (e.g. `email.search`, `email.get`); those land
 * in their own register call from the parser stream.
 *
 * Idempotent: calling `register()` more than once is a no-op rather
 * than an error so that re-import during tests / hot-reload doesn't
 * blow up the registry's "already registered" guard.
 */
export function register(): void {
  if (adapterRegistry.get('google-gmail')) {
    return;
  }
  adapterRegistry.register(new GmailAdapter());
}
