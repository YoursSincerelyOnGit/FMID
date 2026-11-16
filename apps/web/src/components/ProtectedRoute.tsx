import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import type { Role } from '../lib/roles';
import { Loading } from './ui';

/** UX gate only. The database (RLS + RPC checks) is the real boundary. */
export function ProtectedRoute({ allowedRoles }: { allowedRoles?: Role[] }) {
  const { user, profile, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (!profile) return <Navigate to="/unauthorized" replace />;
  if (allowedRoles && !allowedRoles.includes(profile.role)) return <Navigate to="/unauthorized" replace />;
  return <Outlet />;
}
