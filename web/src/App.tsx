import { Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Login } from './pages/Login';
import { Today } from './pages/Today';
import { Visualizer } from './pages/Visualizer';
import { useAuthGate } from './lib/auth';

/**
 * Top-level route table.
 *
 *   /login   public passphrase form.
 *   /        Today view, gated behind the household passphrase. The
 *            gate is a wrapper component that calls `useAuthGate` and
 *            redirects to `/login` on 401.
 *   *        falls back to /.
 */
export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <Today />
          </RequireAuth>
        }
      />
      <Route
        path="/visualizer"
        element={
          <RequireAuth>
            <Visualizer />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const gate = useAuthGate();
  if (gate.status === 'loading') {
    return (
      <main className="app-status-shell">
        <p className="app-status">Loading…</p>
      </main>
    );
  }
  if (gate.status === 'unauthed') {
    return <Navigate to="/login" replace />;
  }
  if (gate.status === 'error') {
    return (
      <main className="app-status-shell">
        <p className="app-status app-status-error">
          Could not reach the server: {gate.message}
        </p>
      </main>
    );
  }
  return <>{children}</>;
}
