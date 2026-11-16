import { useState, type SyntheticEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { homeForRole } from '../../lib/roles';
import { ErrorBanner, OkBanner } from '../../components/ui';

export default function Login() {
  const { profile, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!loading && profile) return <Navigate to={homeForRole(profile.role)} replace />;

  async function submit(e: SyntheticEvent) {
    e.preventDefault(); setBusy(true); setError(null); setInfo(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setError('Incorrect email or password.');
    setBusy(false);
  }
  async function forgot() {
    if (!email) return setError('Enter your email first, then press "Forgot password".');
    setError(null);
    await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback` });
    setInfo('If that email has an account, a link to set a new password is on its way.');
  }
  return (
    <form onSubmit={submit} className="card stack" style={{ maxWidth: 380, margin: '90px auto' }}>
      <h1 style={{ textAlign: 'center' }}>FMID Register</h1>
      <ErrorBanner msg={error} /><OkBanner msg={info} />
      <label className="f">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" /></label>
      <label className="f">Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></label>
      <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <button type="button" className="btn" onClick={forgot}>Forgot password</button>
      <p className="muted" style={{ textAlign: 'center', margin: 0 }}>Accounts are invite-only. Ask your programme administrator.</p>
    </form>
  );
}
