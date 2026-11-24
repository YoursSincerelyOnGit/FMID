import { useState, type SyntheticEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase, USE_LOCAL_BACKEND } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { homeForRole } from '../../lib/roles';
import { APP_NAME, features } from '../../lib/env';
import { Brand } from '../../components/Brand';
import { ErrorBanner, OkBanner } from '../../components/ui';

const DEMO = ['learner', 'facilitator', 'manager', 'admin', 'dedat'].map((r) => `${r}@fmid-demo.com`);
const LOCAL_DEMO_PASSWORD = 'FmidDemo#2026';   // local backend only: apps/web/local-backend/rpc.ts (LOCAL_PASSWORD)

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
    // NB: name the result `authError` so it never shadows the `error` state above
    const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (authError) {
      console.error('Sign-in failed:', authError);
      const friendly = authError.code === 'invalid_credentials'
        ? 'Incorrect email or password.'
        : 'Could not sign in right now. Please try again.';
      // technical reason only in the dev build, never in production
      setError(features.rawAuthErrors ? `${friendly}  [${authError.status ?? '?'} ${authError.code ?? 'no_code'}: ${authError.message}]` : friendly);
    }
    setBusy(false);
  }

  async function forgot() {
    if (!email.trim()) return setError('Enter your email first, then press "Forgot password".');
    setError(null);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/callback` });
    if (resetError) console.error('Password reset failed:', resetError);
    // same message either way, so the form never reveals whether an account exists
    setInfo('If that email has an account, a link to set a new password is on its way.');
  }

  return (
    <div className="authwrap">
      <form onSubmit={submit} className="card authcard stack">
        <Brand sub={false} />
        <div><h1>Welcome back</h1><p className="sub" style={{ margin: 0 }}>Sign in to the {APP_NAME}.</p></div>
        <ErrorBanner msg={error} /><OkBanner msg={info} />
        <label className="f">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" /></label>
        <label className="f">Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></label>
        <button className="btn primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" className="btn quiet block" onClick={forgot}>Forgot password</button>
        <p className="muted" style={{ textAlign: 'center', margin: 0 }}>Accounts are invite-only. Contact your programme administrator for access.</p>
        {USE_LOCAL_BACKEND ? (
          <div className="devhint"><b>Local mode demo accounts</b> (data stays on this computer). Password: <code>{LOCAL_DEMO_PASSWORD}</code><br />
            {DEMO.map((d) => <code key={d} onClick={() => { setEmail(d); setPassword(LOCAL_DEMO_PASSWORD); }} title="Click to fill">{d}</code>)}</div>
        ) : features.demoLoginHint && (
          <div className="devhint"><b>Dev environment demo accounts</b> (password is in the README)<br />{DEMO.map((d) => <code key={d} onClick={() => setEmail(d)} title="Click to fill">{d}</code>)}</div>
        )}
      </form>
    </div>
  );
}
