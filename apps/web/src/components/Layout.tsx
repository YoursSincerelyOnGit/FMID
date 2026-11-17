import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { roleLabel } from '../lib/roles';
import { routes } from '../routes';
import { rpc } from '../lib/api/rpc';
import { useAction } from '../lib/useLoad';
import { APP_NAME, APP_VERSION, features } from '../lib/env';
import { Brand } from './Brand';
import { ErrorBanner } from './ui';

/** POPIA: GPS, IDs and leave documents are personal information. Accept once, recorded in the database. */
function ConsentGate() {
  const { refreshProfile, signOut } = useAuth();
  const { busy, error, run } = useAction();
  return (
    <div className="authwrap">
      <div className="card consent">
        <Brand />
        <h1>Before you continue</h1>
        <p>FMID records your attendance, your device location at check-in, and any leave documents you upload. This information is used only to run the programme and to report to DEDAT. It is visible to you and to the staff who manage your cohort, and is kept for as long as the programme and DEDAT reporting require.</p>
        <ErrorBanner msg={error} />
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={() => run(async () => { await rpc('accept_consent'); refreshProfile(); })}>I understand and accept</button>
          <button className="btn" onClick={signOut}>Sign out</button>
        </div>
      </div>
    </div>
  );
}

const initials = (name?: string | null) => (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';

export function Layout() {
  const { profile, signOut } = useAuth();
  if (profile && !profile.consented_at) return <ConsentGate />;
  const links = routes.filter((r) => r.nav && profile && r.roles.includes(profile.role));
  return (
    <div className="shell">
      {features.envBanner && (
        <div className="envbar" role="note">
          DEV environment · demo data only, not for real learners · <Link to="/beta">Beta guide &amp; feedback</Link>
        </div>
      )}
      <header className="top">
        <Link to="/" className="brandlink" aria-label="Home"><Brand /></Link>
        <nav aria-label="Main">{links.map((r) => <NavLink key={r.path} to={r.path} end className={({ isActive }) => (isActive ? 'active' : '')}>{r.title}</NavLink>)}</nav>
        <div className="userchip">
          <span className="avatar" aria-hidden="true">{initials(profile?.full_name)}</span>
          <span className="who"><b>{profile?.full_name}</b><small>{profile && roleLabel[profile.role]}</small></span>
          <button className="btn quiet" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <main><Outlet /></main>
      <footer className="foot noprint">{APP_NAME}{APP_VERSION ? ` · v${APP_VERSION}` : ''}</footer>
    </div>
  );
}
