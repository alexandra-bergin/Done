import { useQuery } from '@tanstack/react-query';
import { api, type ApiError } from './api';

/**
 * Frontend auth helpers. Wave 1 has no per-user accounts: signing in
 * means submitting the household passphrase, which the backend trades
 * for an HMAC-signed session cookie.
 */

export interface HouseholdSummary {
  id: string;
  name: string;
  timezone: string;
  zip: string | null;
}

export interface MeResponse {
  ok: true;
  household: HouseholdSummary | null;
}

export type AuthGateState =
  | { status: 'loading' }
  | { status: 'authed'; household: HouseholdSummary | null }
  | { status: 'unauthed' }
  | { status: 'error'; message: string };

export function isApiError(err: unknown): err is ApiError {
  return Boolean(err) && typeof err === 'object' && 'status' in (err as object);
}

export async function loginWithPassphrase(passphrase: string): Promise<void> {
  await api.post<{ ok: true }>('/auth/login', { passphrase });
}

export async function logout(): Promise<void> {
  try {
    await api.post<void>('/auth/logout');
  } catch (err) {
    // Logout is best-effort; ignore network errors so callers always
    // proceed to the login screen.
    if (!isApiError(err)) throw err;
  }
}

/**
 * Hook that pings /api/me and reports auth state. Routes use this to
 * gate access — see App.tsx.
 *
 *   - Treats network/parse failures as `error`.
 *   - Treats 401 as `unauthed` (and lets the route redirect to /login).
 *   - Caches for 30s, doesn't refetch on focus (matches QueryClient
 *     defaults wired up in main.tsx).
 */
export function useAuthGate(): AuthGateState {
  const query = useQuery<MeResponse, ApiError>({
    queryKey: ['me'],
    queryFn: () => api.get<MeResponse>('/api/me'),
    retry: (failureCount, err) => {
      // Don't retry 401s — they're expected when signed out.
      if (isApiError(err) && err.status === 401) return false;
      return failureCount < 2;
    },
  });

  if (query.isPending) return { status: 'loading' };
  if (query.isError) {
    if (query.error.status === 401) return { status: 'unauthed' };
    return { status: 'error', message: query.error.message };
  }
  return { status: 'authed', household: query.data.household };
}
