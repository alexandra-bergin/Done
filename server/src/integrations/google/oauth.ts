import { google, type Auth } from 'googleapis';
import { eq } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { credentials as credentialsTable, integrations as integrationsTable } from '../../db/schema.js';
import { decryptJson, encryptJson } from '../../auth/tokenStore.js';

/**
 * Stored Google OAuth token bundle. Persisted (encrypted) in the
 * `credentials` table; the access_token is short-lived and refreshed
 * lazily via the refresh_token whenever it has expired.
 */
export interface StoredGoogleTokens {
  access_token: string;
  refresh_token: string;
  expiry_date: number;
  scope: string;
  token_type?: string;
  id_token?: string;
}

const REFRESH_SKEW_MS = 60_000; // refresh 60 s before nominal expiry

/**
 * Calendar OAuth scopes. Full read/write access is required because we
 * support both `list_events` and `create_event` tools.
 */
export const CALENDAR_SCOPES: string[] = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/userinfo.email',
];

/**
 * Gmail OAuth scopes. Includes Calendar's userinfo.email so that one
 * shared client knows the authenticated address. Used by the Gmail
 * stream (1.2) — exported here because OAuth helpers are shared across
 * Google adapters.
 */
export const GMAIL_SCOPES: string[] = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
];

/**
 * Returns the absolute redirect URI Google will call after the user
 * grants consent. Both the Calendar and Gmail flows reuse the same
 * callback path in `routes/auth/google.ts`.
 */
export function getRedirectUri(): string {
  const base = process.env.PUBLIC_BASE_URL;
  if (!base) {
    throw new Error('PUBLIC_BASE_URL is required for Google OAuth redirect');
  }
  return `${base.replace(/\/$/, '')}/auth/google/callback`;
}

/**
 * Pull Google client credentials from the environment. We resolve them
 * lazily on every call so tests / dev can mutate `process.env` between
 * runs without restarting the process.
 */
export function getGoogleClientConfig(): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set for Google OAuth',
    );
  }
  return {
    clientId,
    clientSecret,
    redirectUri: getRedirectUri(),
  };
}

/**
 * Build a fresh `OAuth2Client` (no credentials applied). Callers must
 * either set tokens via `setCredentials()` or generate a consent URL.
 */
export function createOAuthClient(): Auth.OAuth2Client {
  const { clientId, clientSecret, redirectUri } = getGoogleClientConfig();
  return new google.auth.OAuth2({
    clientId,
    clientSecret,
    redirectUri,
  });
}

/**
 * Build a Google consent URL. `state` should embed the integration row
 * id (or owner_member_id) so the callback knows where to attach tokens.
 */
export function buildAuthUrl(scopes: string[], state: string): string {
  const client = createOAuthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: scopes,
    state,
  });
}

/**
 * Exchange the authorization `code` Google sent to the redirect URI for
 * a token bundle. Throws if Google does not return a `refresh_token`
 * (which happens if the user previously authorised the app and we did
 * not pass `prompt=consent`).
 */
export async function exchangeCodeForTokens(code: string): Promise<StoredGoogleTokens> {
  const client = createOAuthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.access_token || !tokens.refresh_token) {
    throw new Error(
      'Google did not return a refresh_token. Re-run the consent flow with prompt=consent.',
    );
  }
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expiry_date: tokens.expiry_date ?? Date.now() + 3500 * 1000,
    scope: tokens.scope ?? '',
    ...(tokens.token_type ? { token_type: tokens.token_type } : {}),
    ...(tokens.id_token ? { id_token: tokens.id_token } : {}),
  };
}

/**
 * Load the encrypted credential blob for an integration and decrypt it.
 * Returns `null` when no row exists yet (e.g. before the user has
 * completed the OAuth dance).
 */
export async function loadStoredTokens(
  integrationId: string,
): Promise<StoredGoogleTokens | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(credentialsTable)
    .where(eq(credentialsTable.integrationId, integrationId));
  const row = rows[0];
  if (!row) return null;
  return decryptJson<StoredGoogleTokens>({
    encryptedBlob: row.encryptedBlob,
    iv: row.iv,
  });
}

/**
 * Persist (or replace) the encrypted credential blob for an
 * integration. `expiresAt` is mirrored on the row for cheap "needs
 * refresh?" queries without decrypting.
 */
export async function saveStoredTokens(
  integrationId: string,
  tokens: StoredGoogleTokens,
): Promise<void> {
  const db = getDb();
  const blob = encryptJson(tokens);
  const now = new Date();
  const expiresAt = new Date(tokens.expiry_date);

  const existing = await db
    .select()
    .from(credentialsTable)
    .where(eq(credentialsTable.integrationId, integrationId));

  if (existing[0]) {
    await db
      .update(credentialsTable)
      .set({
        encryptedBlob: blob.encryptedBlob,
        iv: blob.iv,
        expiresAt,
        updatedAt: now,
      })
      .where(eq(credentialsTable.integrationId, integrationId));
  } else {
    await db.insert(credentialsTable).values({
      integrationId,
      encryptedBlob: blob.encryptedBlob,
      iv: blob.iv,
      expiresAt,
      updatedAt: now,
    });
  }
}

/**
 * Update the `integrations` row's `status`, `lastError`, and
 * `updatedAt`. Used by the OAuth callback to flip a row to `active`,
 * and by adapters when refresh permanently fails.
 */
export async function updateIntegrationStatus(
  integrationId: string,
  status: 'pending' | 'active' | 'reauth_required' | 'error' | 'disabled',
  lastError: string | null = null,
): Promise<void> {
  const db = getDb();
  await db
    .update(integrationsTable)
    .set({ status, lastError, updatedAt: new Date() })
    .where(eq(integrationsTable.id, integrationId));
}

/**
 * Returns an `OAuth2Client` ready to make API calls for the given
 * integration. If the stored access_token is expired (or about to
 * expire), refresh it via the refresh_token and persist the new
 * bundle. Throws if no credentials exist or the refresh fails.
 */
export async function getAuthorizedClient(
  integrationId: string,
): Promise<Auth.OAuth2Client> {
  const tokens = await loadStoredTokens(integrationId);
  if (!tokens) {
    throw new Error(`No stored Google credentials for integration ${integrationId}`);
  }

  const client = createOAuthClient();
  client.setCredentials(tokens);

  const isExpired =
    !tokens.expiry_date || tokens.expiry_date <= Date.now() + REFRESH_SKEW_MS;
  if (isExpired) {
    try {
      const { credentials: refreshed } = await client.refreshAccessToken();
      const next: StoredGoogleTokens = {
        access_token: refreshed.access_token ?? tokens.access_token,
        refresh_token: refreshed.refresh_token ?? tokens.refresh_token,
        expiry_date: refreshed.expiry_date ?? Date.now() + 3500 * 1000,
        scope: refreshed.scope ?? tokens.scope,
        ...(refreshed.token_type ? { token_type: refreshed.token_type } : {}),
        ...(refreshed.id_token ? { id_token: refreshed.id_token } : {}),
      };
      await saveStoredTokens(integrationId, next);
      client.setCredentials(next);
    } catch (err) {
      await updateIntegrationStatus(
        integrationId,
        'reauth_required',
        err instanceof Error ? err.message : String(err),
      );
      throw err;
    }
  }

  return client;
}
