import { useLayoutEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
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
      <div className="authpane single"><div className="card consent">
        <Brand />
        <h1>Before you continue</h1>
        <p>The Digital Register records your attendance, your device location at check-in, and any leave documents you upload. This information is used only to run the programme and to report to DEDAT. It is visible to you and to the staff who manage your cohort, and is kept for as long as the programme and DEDAT reporting require.</p>
        <ErrorBanner msg={error} />
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={() => run(async () => { await rpc('accept_consent'); refreshProfile(); })}>I understand and accept</button>
          <button className="btn" onClick={signOut}>Sign out</button>
        </div>
      </div></div>
    </div>
  );
}

const initials = (name?: string | null) => (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
const staffGroups = [
  { title: 'Attendance', paths: ['/register', '/manager/signoff', '/reports'] },
  { title: 'Learner support', paths: ['/manager/leave', '/manager/issues'] },
  { title: 'Programme setup', paths: ['/admin/users', '/admin/cohorts', '/admin/placements', '/locations', '/admin/leave'] },
];

export function Layout() {
  const { profile, signOut } = useAuth();
  const { pathname } = useLocation();
  const pill = useRef<HTMLDivElement>(null);
  const links = routes.filter((r) => r.nav && profile && r.roles.includes(profile.role));
  const grouped = profile?.role === 'manager' || profile?.role === 'admin';
  const navLink = (r: (typeof links)[number]) => <NavLink key={r.path} to={r.path} end
    onClick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}
    className={({ isActive }) => (isActive ? 'active' : '')}>{r.title}</NavLink>;
  // Glass tab indicator: one lens that springs to the active tab. It is measured from the real layout, and it also
  // keeps the active tab in view on a narrow screen where the tab bar scrolls sideways.
  useLayoutEffect(() => {
    const nav = pill.current;
    if (!nav) return;
    const place = () => {
      const a = nav.querySelector<HTMLElement>('a.active');
      nav.style.setProperty('--ind-o', a ? '1' : '0');
      if (!a) return;
      nav.style.setProperty('--ind-x', `${a.offsetLeft}px`);
      nav.style.setProperty('--ind-w', `${a.offsetWidth}px`);
      a.scrollIntoView({ inline: 'center', block: 'nearest' });
    };
    place();
    const raf = requestAnimationFrame(() => { nav.dataset.ready = '1'; });   // first placement is instant, later ones animate
    window.addEventListener('resize', place);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', place); };
  }, [pathname, links.length, profile?.consented_at, grouped]);
  if (profile && !profile.consented_at) return <ConsentGate />;
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      {features.envBanner && (
        <div className="envbar" role="note">
          DEV environment · demo data only, not for real learners · <Link to="/beta">Beta guide &amp; feedback</Link>
        </div>
      )}
      <header className="top">
        <Link to="/" className="brandlink" aria-label="Forvis Mazars, home"><Brand /></Link>
        <div className="userchip">
          <span className="avatar" aria-hidden="true">{initials(profile?.full_name)}</span>
          <span className="who"><b>{profile?.full_name}</b><small>{profile && roleLabel[profile.role]}</small></span>
          <button className="btn quiet" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <nav className={`navbar${grouped ? ' grouped-nav' : ''}`} aria-label="Main">
        {grouped ? <>
          {links.filter((r) => r.path === '/manager').map(navLink)}
          {staffGroups.map((group) => (
            <details key={group.title} className="nav-group">
              <summary className={group.paths.includes(pathname) ? 'active' : undefined}>{group.title}</summary>
              <div>{group.paths.flatMap((path) => links.filter((r) => r.path === path)).map(navLink)}</div>
            </details>
          ))}
          {links.filter((r) => r.devOnly).map(navLink)}
        </> : <div className="navpill" ref={pill}>
          <span className="navind" aria-hidden="true" />
          {links.map(navLink)}
        </div>}
      </nav>
      <main id="main" key={pathname} tabIndex={-1} className="pagefade"><Outlet /></main>
      <footer className="foot noprint"><span>{APP_NAME}</span><span>{APP_VERSION ? `v${APP_VERSION}` : ''}</span></footer>
    </div>
  );
}
