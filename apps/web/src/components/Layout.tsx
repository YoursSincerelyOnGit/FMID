import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { roleLabel } from '../lib/roles';
import { routes } from '../routes';
import { rpc } from '../lib/api/rpc';
import { useAction } from '../lib/useLoad';
import { ErrorBanner } from './ui';

/** POPIA: GPS, IDs and leave documents are personal information. Accept once, recorded in the database. */
function ConsentGate() {
  const { refreshProfile, signOut } = useAuth();
  const { busy, error, run } = useAction();
  return (
    <div className="card" style={{ maxWidth: 560, margin: '60px auto' }}>
      <h1>Before you continue</h1>
      <p>FMID records your attendance, your device location at check-in, and any leave documents you upload. This information is used only to run the programme and to report to DEDAT. It is visible to you and to the staff who manage your cohort, and is kept for as long as the programme and DEDAT reporting require.</p>
      <ErrorBanner msg={error} />
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={() => run(async () => { await rpc('accept_consent'); refreshProfile(); })}>I understand and accept</button>
        <button className="btn" onClick={signOut}>Sign out</button>
      </div>
    </div>
  );
}

export function Layout() {
  const { profile, signOut } = useAuth();
  if (profile && !profile.consented_at) return <ConsentGate />;
  const links = routes.filter((r) => r.nav && profile && r.roles.includes(profile.role));
  return (
    <>
      <header className="top">
        <strong style={{ color: 'var(--navy)' }}>FMID</strong>
        <nav>{links.map((r) => <NavLink key={r.path} to={r.path} end className={({ isActive }) => (isActive ? 'active' : '')}>{r.title}</NavLink>)}</nav>
        <span className="muted">{profile?.full_name} · {profile && roleLabel[profile.role]}</span>
        <button className="btn" onClick={signOut}>Sign out</button>
      </header>
      <main><Outlet /></main>
    </>
  );
}
