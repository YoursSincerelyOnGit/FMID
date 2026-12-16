import { useState, type SyntheticEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { homeForRole } from '../../lib/roles';
import { APP_NAME, features } from '../../lib/env';
import { Brand } from '../../components/Brand';
import { Icon } from '../../components/Icon';
import { ErrorBanner, OkBanner } from '../../components/ui';

const DEMO = ['learner', 'facilitator', 'manager', 'admin', 'dedat'].map((r) => `${r}@fmid-demo.com`);

export default function Login() {
  const { profile, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [caps, setCaps] = useState(false);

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
      <section className="authhero" aria-label="About FMID">
        <img className="authphoto" src="/brand/login-hero.jpg" alt="" />
        <span className="supergraphic" aria-hidden="true" />
        <div className="authhero-in">
          <h2 className="display">What is FMID</h2>
          <p>Aligning people, education, skills and opportunities in the digital economy.</p>
          <Link to="/about" viewTransition className="readmore">Read more<Icon name="arrow" size={18} /></Link>
        </div>
      </section>
      <div className="authpane">
        <form onSubmit={submit} className="card authcard stack">
          <Brand />
          <div><h1>Welcome back</h1><p className="sub" style={{ margin: 0 }}>Sign in to the {APP_NAME}.</p></div>
          <ErrorBanner msg={error} /><OkBanner msg={info} persist />
          <label className="f">Email<span className="inwrap"><Icon name="mail" size={18} /><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" autoFocus /></span></label>
          <label className="f">Password
            <span className="inwrap">
              <Icon name="lock" size={18} />
              <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" style={{ paddingRight: 44 }}
                onKeyUp={(e) => setCaps(e.getModifierState?.('CapsLock') ?? false)} onBlur={() => setCaps(false)} />
              <button type="button" className="btn quiet" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'} aria-pressed={showPw}
                style={{ position: 'absolute', right: 2, top: 1, minHeight: 40, padding: '0 10px' }}><Icon name={showPw ? 'eyeOff' : 'eye'} size={18} /></button>
            </span>
          </label>
          {caps && <p className="hint" role="status"><Icon name="alert" size={14} /> Caps Lock is on</p>}
          <button className="btn primary big block" disabled={busy} aria-busy={busy}>{busy ? 'Signing in…' : <>Sign in<Icon name="arrow" size={18} /></>}</button>
          <button type="button" className="btn quiet block" onClick={forgot}>Forgot password</button>
          <p className="muted" style={{ textAlign: 'center', margin: 0 }}>Accounts are invite-only. Contact your programme administrator for access.</p>
          <p className="authabout"><Link to="/about" viewTransition>What is FMID?</Link></p>
          {features.demoLoginHint && (
            <div className="devhint"><b>Dev environment demo accounts</b> (password is in the README)<br />{DEMO.map((d) => <code key={d} onClick={() => setEmail(d)} title="Click to fill">{d}</code>)}</div>
          )}
        </form>
      </div>
    </div>
  );
}
