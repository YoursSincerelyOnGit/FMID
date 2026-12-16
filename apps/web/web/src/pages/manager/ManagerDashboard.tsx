import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useLoad';
import { query } from '../../lib/api/rpc';
import { loadCohortOverview } from '../../lib/cohortOverview';
import { absencesByWeekday, approvalBacklog, between, learnersNeedingAttention, mondayOf, pct, punctuality, rate, sparkPath, weeklyRates, WEEKDAYS, counted } from '../../lib/metrics';
import { addDays, dateOf, fmtDay, saStart, saToday } from '../../lib/time';
import type { LocationRow, RegisterRow } from '../../lib/models';
import { LocationForm } from '../../components/LocationForm';
import { PlacementForm } from '../../components/PlacementForm';
import { LocationsMap } from '../../components/LocationMap';
import { SignChip } from '../../components/register/CohortList';
import { Bar, Empty, ErrorBanner, Loading, Modal, OkBanner, Page, Pill, Stat, titleCase } from '../../components/ui';

type LeaveRow = { id: string; learner_id: string; full_name: string | null; cohort_id: string | null; starts_on: string; ends_on: string; leave_type: string };
type IssueRow = { id: string; category: string; status: string; created_at: string };
type Placement = { id: string; learner_id: string; starts_on: string; ends_on: string; profiles: { full_name: string | null } | null; locations: { name: string } | null };

const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => { const { count: n, error } = await q; if (error) throw new Error('Could not load the dashboard.'); return n ?? 0; };

/** Manager home: what needs attention, how each cohort is doing, leave, issues, WIL and locations. Metric rules: lib/metrics.ts. */
export default function ManagerDashboard() {
  const nav = useNavigate();
  const today = saToday();
  const trendFrom = addDays(mondayOf(today), -49);   // 8 weeks of rows feed every panel
  const [addingPlacement, setAddingPlacement] = useState(false);
  const [location, setLocation] = useState<LocationRow | 'new' | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const { data, error, loading, reload } = useLoad(async () => {
    const [overview, leavePending, leaveApproved, issues, placements, locations] = await Promise.all([
      loadCohortOverview(trendFrom, today, trendFrom),
      count(supabase.from('leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
      query<LeaveRow[]>(supabase.from('leave_register').select('id, learner_id, full_name, cohort_id, starts_on, ends_on, leave_type').lte('starts_on', addDays(today, 14)).gte('ends_on', today).order('starts_on')),
      query<IssueRow[]>(supabase.from('issues').select('id, category, status, created_at').in('status', ['open', 'in_progress'])),
      query<Placement[]>(supabase.from('learner_placements').select('id, learner_id, starts_on, ends_on, profiles!learner_placements_learner_id_fkey(full_name), locations(name)').gte('ends_on', today).order('ends_on')),
      query<LocationRow[]>(supabase.from('locations').select('*').order('name')),
    ]);
    const wilSessions = await query<{ cohort_id: string; starts_at: string }[]>(supabase.from('sessions').select('cohort_id, starts_at')
      .eq('activity_type', 'wil').gte('starts_at', saStart(today)).lt('starts_at', saStart(addDays(today, 15))));
    const learners = await query<{ id: string; full_name: string | null; cohort_id: string | null }[]>(supabase.from('profiles').select('id, full_name, cohort_id').eq('role', 'learner').eq('is_active', true));
    return { overview, leavePending, leaveApproved, issues, placements, locations, wilSessions, learners };
  }, [today]);

  const m = useMemo(() => {
    if (!data) return null;
    const { list, pending, upcoming } = data.overview;
    const all = list.flatMap((o) => o.rows);
    const d30 = addDays(today, -29);
    const health = list.map((o) => { const r30 = between(o.rows, d30, today); const c = counted(r30, today);
      return { o, rate: rate(r30, today), late: punctuality(r30, today), absences: c.filter((r) => r.status !== 'present' && r.status !== 'late').length };
    });
    const atRisk = list.flatMap((o) => learnersNeedingAttention(o.rows, today));
    const readyCount = list.filter((o) => o.sign === 'ready').length;
    // issues
    const byCat = new Map<string, number>(); for (const i of data.issues) byCat.set(i.category, (byCat.get(i.category) ?? 0) + 1);
    const oldestIssue = data.issues.length ? Math.floor((Date.now() - Math.min(...data.issues.map((i) => new Date(i.created_at).getTime()))) / 86_400_000) : 0;
    // leave
    const outToday = data.leaveApproved.filter((l) => l.starts_on <= today && l.ends_on >= today);
    const outThisWeek = data.leaveApproved.filter((l) => l.starts_on <= addDays(mondayOf(today), 6) && l.ends_on >= mondayOf(today));
    const outNext14 = data.leaveApproved.filter((l) => l.starts_on > today);
    // WIL
    const endingSoon = data.placements.filter((p) => p.starts_on <= today && p.ends_on <= addDays(today, 14));
    const activeToday = data.placements.filter((p) => p.starts_on <= today && p.ends_on >= today);
    const wilCohorts = new Set(data.wilSessions.map((s) => s.cohort_id));
    const placed = new Set(data.placements.filter((p) => p.starts_on <= addDays(today, 14) && p.ends_on >= today).map((p) => p.learner_id));
    const unplaced = data.learners.filter((l) => l.cohort_id && wilCohorts.has(l.cohort_id) && !placed.has(l.id));
    // locations
    const usage = new Map<string, number>(); for (const u of upcoming.filter((x) => x.starts_at < saStart(addDays(today, 14)))) usage.set(u.location_id, (usage.get(u.location_id) ?? 0) + 1);
    return { all, health, atRisk, readyCount, byCat, oldestIssue, outToday, outThisWeek, outNext14, endingSoon, activeToday, unplaced, usage,
      approvalLink: (() => { const ids = [...new Set(pending.map((p) => p.cohort_id))]; return ids.length === 1 ? `/register/${ids[0]}?tab=approvals&from=${trendFrom}&to=${today}` : '/register?filter=approval'; })(),
      backlog: approvalBacklog(pending), weekly: weeklyRates(all, today), dow: absencesByWeekday(all, today) };
  }, [data, today]);

  if (loading && !data) return <Loading />;
  const mapLocs = (data?.locations ?? []).filter((l) => l.is_active);
  const sparkFor = (rows: RegisterRow[]) => sparkPath(weeklyRates(rows, today).map((w) => w.rate), 120, 32, 3);
  const done = (msg: string) => { setOk(msg); reload(); };

  return (
    <Page title="Dashboard" sub="What needs you, and how every cohort is doing. Attendance rate = (present + late) ÷ expected learner-sessions, leave days excluded.">
      <ErrorBanner msg={error} /><OkBanner msg={ok} />
      {m && data && (<>
        <h2>Needs attention</h2>
        <div className="statstrip">
          <Stat n={m.backlog.count} label={`Attendance records waiting for approval${m.backlog.count ? ` (oldest ${m.backlog.oldestDays} d)` : ''}`} to={m.approvalLink} tone={m.backlog.count ? 'warn' : undefined} />
          <Stat n={data.leavePending} label="Leave requests to decide" to="/manager/leave" tone={data.leavePending ? 'warn' : undefined} />
          <Stat n={data.issues.length} label="Open issues" to="/manager/issues" tone={data.issues.length ? 'warn' : undefined} />
          <Stat n={m.readyCount} label="Cohorts ready to sign off" to="/register?filter=ready" tone={m.readyCount ? 'ok' : undefined} />
          <Stat n={m.atRisk.length} label="Learners at risk" tone={m.atRisk.length ? 'bad' : undefined} />
        </div>

        {m.atRisk.length > 0 && <div className="card"><h3>Learners at risk</h3>
          {m.atRisk.slice(0, 8).map((a) => <div key={a.id} className="row between" style={{ margin: '4px 0' }}><Link to={`/register/learners/${a.id}`}>{a.name}</Link><Pill tone="warn" icon="alert">{a.reason}</Pill></div>)}
          {m.atRisk.length > 8 && <p className="muted" style={{ marginBottom: 0 }}>+ {m.atRisk.length - 8} more</p>}</div>}

        <h2>Cohort health</h2>
        {m.health.length === 0 ? <Empty icon="folder">No cohorts yet.</Empty> : (
          <div className="tablewrap"><table>
            <thead><tr><th>Cohort</th><th>Learners</th><th>Attendance (30 d)</th><th>Late</th><th>Absences</th><th>Awaiting approval</th><th>Sign-off</th><th>Next session</th></tr></thead>
            <tbody>{m.health.map(({ o, rate: r, late, absences }) => (
              <tr key={o.cohort.id} className="clickrow" tabIndex={0} onClick={() => nav(`/register/${o.cohort.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') nav(`/register/${o.cohort.id}`); }}>
                <td><b>{o.cohort.name}</b></td><td>{o.learners}</td><td><b>{pct(r)}</b></td><td>{pct(late)}</td><td>{absences}</td>
                <td>{o.pending.length > 0 ? <Pill tone="warn" icon="alert">{o.pending.length}</Pill> : '0'}</td><td><SignChip sign={o.sign} /></td>
                <td>{o.next ? `${fmtDay(dateOf(o.next.starts_at))} · ${o.next.title}` : <span className="muted">None scheduled</span>}</td></tr>))}</tbody>
          </table></div>)}

        <h2>Trends</h2>
        <div className="grid2">
          <div className="card"><h3>Weekly attendance rate · 8 weeks</h3>
            {m.health.map(({ o }) => { const sp = sparkFor(o.rows); const last = weeklyRates(o.rows, today).slice(-1)[0]?.rate ?? null;
              return <div key={o.cohort.id} className="row between" style={{ margin: '6px 0' }}><span>{o.cohort.name}</span>
                <svg width="120" height="32" viewBox="0 0 120 32" role="img" aria-label={`${o.cohort.name} weekly attendance`}><path d={sp.d} fill="none" stroke="var(--blue)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg><b>{pct(last)}</b></div>; })}
            {m.health.length === 0 && <p className="muted">No data yet.</p>}</div>
          <div className="card"><h3>Absences by weekday · 8 weeks</h3>
            {WEEKDAYS.map((d, i) => <Bar key={d} label={d} value={m.dow[i]} max={Math.max(1, ...m.dow)} />)}</div>
        </div>

        <h2>Leave</h2>
        <div className="grid3">
          <div className="card"><h3>{data.leavePending} pending</h3><Link to="/manager/leave">Decide requests</Link></div>
          <div className="card"><h3>Out this week</h3>{m.outThisWeek.length === 0 ? <p className="muted">Nobody.</p> : m.outThisWeek.slice(0, 6).map((l) => <div key={l.id}>{l.full_name} <span className="muted">{l.leave_type} · to {fmtDay(l.ends_on)}</span></div>)}{m.outThisWeek.length > 6 && <p className="muted">+ {m.outThisWeek.length - 6} more</p>}</div>
          <div className="card"><h3>Starting in the next 14 days</h3>{m.outNext14.length === 0 ? <p className="muted">Nobody.</p> : m.outNext14.slice(0, 6).map((l) => <div key={l.id}>{l.full_name} <span className="muted">from {fmtDay(l.starts_on)}</span></div>)}{m.outNext14.length > 6 && <p className="muted">+ {m.outNext14.length - 6} more</p>}</div>
        </div>

        <h2>Issues</h2>
        <div className="card">{data.issues.length === 0 ? <Pill tone="ok" icon="check">No open issues</Pill> : <>
          {[...m.byCat].sort((a, b) => b[1] - a[1]).map(([c, n]) => <Bar key={c} label={titleCase(c)} value={n} max={data.issues.length} />)}
          <p className="muted" style={{ marginBottom: 0 }}>Oldest open issue: {m.oldestIssue} day(s). <Link to="/manager/issues">Open issues</Link></p></>}</div>

        <div className="row between"><h2>Work Integrated Learning</h2><button className="btn primary" onClick={() => setAddingPlacement(true)}>Add placement</button></div>
        <div className="statstrip">
          <Stat n={m.activeToday.length} label="Placements active today" />
          <Stat n={m.endingSoon.length} label="Placements ending within 14 days" tone={m.endingSoon.length ? 'warn' : undefined} />
          <Stat n={m.unplaced.length} label="Learners in a WIL period with no placement" tone={m.unplaced.length ? 'bad' : 'ok'} />
        </div>
        {m.unplaced.length > 0 && <div className="card"><h3>No placement yet</h3><div className="row" style={{ gap: 6 }}>{m.unplaced.slice(0, 24).map((l) => <Pill key={l.id} tone="bad" icon="alert">{l.full_name ?? 'Unknown'}</Pill>)}{m.unplaced.length > 24 && <span className="muted">+ {m.unplaced.length - 24} more</span>}</div></div>}
        {m.endingSoon.length > 0 && <div className="tablewrap"><table><thead><tr><th>Learner</th><th>Host employer</th><th>Ends</th></tr></thead>
          <tbody>{m.endingSoon.map((p) => <tr key={p.id}><td>{p.profiles?.full_name}</td><td>{p.locations?.name}</td><td>{fmtDay(p.ends_on)}</td></tr>)}</tbody></table></div>}

        <div className="row between"><h2>Locations</h2><button className="btn primary" onClick={() => setLocation('new')}>Add location</button></div>
        {mapLocs.length > 0 && <LocationsMap locations={mapLocs} height={280} />}
        <div className="tablewrap" style={{ marginTop: 12 }}><table>
          <thead><tr><th>Location</th><th>Type</th><th>Radius</th><th>Sessions, next 14 days</th><th /></tr></thead>
          <tbody>{data.locations.map((l) => <tr key={l.id}><td>{l.name} {!l.is_active && <Pill>inactive</Pill>}</td><td>{l.location_type.replace('_', ' ')}</td><td>{l.radius_meters} m</td><td>{data && m.usage.get(l.id) ? <b>{m.usage.get(l.id)}</b> : <span className="muted">0</span>}</td>
            <td><button className="btn" onClick={() => setLocation(l)}>Edit</button></td></tr>)}</tbody></table></div>
      </>)}

      <Modal open={addingPlacement} onClose={() => setAddingPlacement(false)} title="Add a WIL placement">
        <PlacementForm onSaved={() => { setAddingPlacement(false); done('Placement saved.'); }} />
      </Modal>
      <Modal open={location !== null} onClose={() => setLocation(null)} title={location && location !== 'new' ? 'Edit location' : 'Add location'} wide>
        {location && <LocationForm initial={location === 'new' ? null : location} onCancel={() => setLocation(null)} onSaved={() => { setLocation(null); done('Location saved.'); }} />}
      </Modal>
    </Page>
  );
}
