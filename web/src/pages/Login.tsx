import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { loginWithPassphrase, isApiError } from '../lib/auth';

/**
 * Single-input passphrase login. On success, invalidates the `me`
 * query so `useAuthGate` re-runs, then navigates to the Today page.
 */
export function Login() {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await loginWithPassphrase(passphrase);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      navigate('/', { replace: true });
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        setError('Wrong passphrase');
      } else if (isApiError(err) && err.status === 400) {
        setError('Enter a passphrase');
      } else {
        setError('Could not sign in. Try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="flex justify-center mb-2">
          <img src="/logo.png" alt="done logo" className="h-16 object-contain" />
        </div>
        <p className="auth-subtitle text-center">Enter the household passphrase to continue.</p>
        <label className="auth-label" htmlFor="passphrase">
          Passphrase
        </label>
        <input
          id="passphrase"
          name="passphrase"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          className="auth-input"
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? 'auth-error' : undefined}
        />
        {error ? (
          <p id="auth-error" className="auth-error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="auth-submit" disabled={submitting || passphrase.length === 0}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
