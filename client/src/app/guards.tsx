import { useQuery } from '@tanstack/react-query';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Dna } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { authApi } from '../services/api/endpoints';
import { qk } from '../features/queries';
import type { Role } from '../types';

// First-run gate. The API is the authority on whether any user exists: while
// the database is empty every route funnels to /setup, and once the bootstrap
// admin exists /setup is no longer reachable. If the local API is unreachable,
// fall through to the normal screens so they can show the real connection error
// instead of trapping the renderer behind a splash.
export function SetupGate() {
  const loc = useLocation();
  const status = useQuery({
    queryKey: qk.setupStatus,
    queryFn: authApi.setupStatus,
    retry: false,
  });

  if (status.isPending) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-[#F8FAFC]"
        role="status"
        aria-live="polite"
      >
        <Dna className="h-6 w-6 animate-spin text-[#0F5C6E]" aria-hidden />
        <span className="sr-only">Starting LabTrack</span>
      </div>
    );
  }

  if (status.isError || !status.data) return <Outlet />;

  if (status.data.needsSetup) {
    return loc.pathname === '/setup' ? <Outlet /> : <Navigate to="/setup" replace />;
  }

  if (loc.pathname === '/setup') return <Navigate to="/login" replace />;
  return <Outlet />;
}

// Borrowers never log in — guards only separate STAFF from ADMIN surfaces.
export function ProtectedRoute() {
  const { token } = useAuthStore();
  const loc = useLocation();
  if (!token) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <Outlet />;
}

export function RoleRoute({ roles }: { roles: Role[] }) {
  const { user, token } = useAuthStore();
  if (!token) return <Navigate to="/login" replace />;
  if (!user || !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
