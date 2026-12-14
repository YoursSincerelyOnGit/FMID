import { Navigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { Loading } from '../../components/ui';

/** Invite / password-reset landing: supabase-js reads the URL token; we wait, then ask for a password. */
export default function AuthCallback() {
  const { user, loading } = useAuth();
  if (loading) return <Loading what="Signing you in…" />;
  return <Navigate to={user ? '/account/password' : '/login'} replace />;
}
