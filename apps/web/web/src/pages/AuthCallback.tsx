import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

/** Invite / magic-link landing: supabase-js reads the URL token; we wait, then send them to set a password. */
export default function AuthCallback() {
  const { user, loading } = useAuth();
  if (loading) return <p style={{ padding: 20 }}>Signing you in…</p>;
  return <Navigate to={user ? '/account/password' : '/login'} replace />;
}
