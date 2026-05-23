import { Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Login } from './pages/Login';
import { Today } from './pages/Today';
import { Visualizer } from './pages/Visualizer';
import { Slideshow } from './pages/Slideshow';
import { BrandStandards } from './pages/BrandStandards';
import { Notes } from './pages/Notes';
import { useAuthGate } from './lib/auth';
import { ThemeProvider } from './components/ThemeProvider';

/**
 * Top-level route table.
 *
 *   /login       public passphrase form.
 *   /slideshow   public hackathon presentation slideshow.
 *   /brand       public brand standards visualizer.
 *   /            Today view, gated behind the household passphrase.
 *   /notes       Notes page, gated.
 *   /visualizer  integration dashboard / simulator, gated.
 *   *            falls back to /.
 */
export function App() {
  return (
    <ThemeProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/slideshow" element={<Slideshow />} />
        <Route path="/brand" element={<BrandStandards />} />
        <Route
          path="/"
          element={
            <RequireAuth>
              <Today />
            </RequireAuth>
          }
        />
        <Route
          path="/notes"
          element={
            <RequireAuth>
              <Notes />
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
    </ThemeProvider>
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
