import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, rpc, write } from '../../lib/api/rpc';
import { addDays, dateOf, fmtDay, fmtTime, saStart, saToday } from '../../lib/time';
import { ACTIVITY, type ActivityType, type SessionRow } from '../../lib/models';
import { ActivityBadge, Empty, ErrorBanner, Field, Loading, Page, Pill } from '../../components/ui';

type Att = { session_id: string; status: string; facilitator_verified_at: string | null };
type Opt = { id: string; name: string };

export default function FacilitatorToday() {
  const { profile } = useAuth();
  const today = saToday();
  const { data, error, loading, reload } = useLoad(async () => {
    const [sessions, links, locations] = await Promise.all([
      query<SessionRow[]>(supabase.from('sessions').select('*, cohorts(name), locations(name)')
        .gte('starts_at', saStart(addDays(today, -7))).lt('starts_at', saStart(addDays(today, 15))).order('starts_at')),
      query<{ cohorts: Opt | Opt[] | null }[]>(supabase.from('cohort_facilitators').select('cohorts(id, name)').eq('facilitator_id', profile!.id)),
      query<Opt[]>(supabase.from('locations').select('id, name').eq('is_active', true).order('name')),
    ]);
    const cohorts = links.flatMap((l) => (Array.isArray(l.cohorts) ? l.cohorts : l.cohorts ? [l.cohorts] : []));
    const ids = sessions.map((s) => s.id);
    const cohortIds = [...new Set(sessions.map((s) => s.cohort_id))];
    const [att, learners] = await Promise.all([
      ids.length ? query<Att[]>(supabase.from('attendance').select('session_id, status, facilitator_verified_at').in('session_id', ids)) : Promise.resolve([] as Att[]),
      cohortIds.length ? query<{ id: string; cohort_id: string }[]>(supabase.from('profiles').select('id, cohort_id').eq('role', 'learner').eq('is_active', true).in('cohort_id', cohortIds)) : Promise.resolve([]),
    ]);
    return { sessions, cohorts, locations, att, learners };
  }, [profile?.id]);
  const act = useAction();
  const [live, setLive] = useState({ cohort: '', location: '', title: '', activity: 'other' as ActivityType, minutes: 120 });

  if (loading && !data) return <Loading />;
  const sessions = data?.sessions ?? [];
  const stat = (s: SessionRow) => {
    const rows = (data?.att ?? []).filter((a) => a.session_id === s.id);
    const here = rows.filter((a) => a.status === 'present' || a.status === 'late').length;
    const expected = (data?.learners ?? []).filter((l) => l.cohort_id === s.cohort_id).length;
    return { here, expected, hasRows: rows.length > 0, verified: rows.length > 0 && rows.every((a) => a.facilitator_verified_at) };
  };
  const todays = sessions.filter((s) => dateOf(s.starts_at) === today);
  const others = sessions.filter((s) => dateOf(s.starts_at) !== today);

  const startLive = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    await rpc('start_live_session', { p_cohort: live.cohort, p_location: live.location, p_title: live.title, p_activity: live.activity, p_minutes: live.minutes });
    setLive({ ...live, title: '' }); reload();
  }); };
  const remove = (s: SessionRow) => { if (!window.confirm(`Delete "${s.title}"?`)) return; act.run(async () => { await write(supabase.from('sessions').delete().eq('id', s.id)); reload(); }); };

  const Card = (s: SessionRow) => { const st = stat(s); return (
    <div key={s.id} className="card row between">
      <div>
        <h3>{s.title} {s.is_live && <Pill bg="#fef08a" color="#854d0e">Live</Pill>} {s.is_active ? <Pill bg="#dcfce7" color="#166534">Check-in open</Pill> : s.closed_at ? <Pill>Closed</Pill> : <Pill>Scheduled</Pill>}</h3>
        <ActivityBadge type={s.activity_type} />
        <p className="muted" style={{ margin: '6px 0 0' }}>{s.cohorts?.name} · {s.locations?.name}<br />{fmtDay(dateOf(s.starts_at))} {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)}</p>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 22, fontWeight: 700 }}>{st.here}<span className="muted"> / {st.expected} here</span></div>
        {st.verified && <div className="muted">✓ You verified this session</div>}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <Link to={`/sessions/${s.id}`}><button className="btn primary">Open roster</button></Link>
          {!st.hasRows && <button className="btn danger" onClick={() => remove(s)}>Delete</button>}
        </div>
      </div>
    </div>); };

  return (
    <Page title="Today's Sessions" sub="Live check-in counts. Sessions open 5 minutes before the start and close 5 minutes after the end.">
      <ErrorBanner msg={error ?? act.error} />
      {todays.length === 0 ? <Empty>No sessions today.</Empty> : todays.map(Card)}
      <h2>Start a drop-in (live) session</h2>
      <form onSubmit={startLive} className="card stack">
        <div className="grid3">
          <Field label="Cohort"><select required value={live.cohort} onChange={(e) => setLive({ ...live, cohort: e.target.value })}><option value="">Select…</option>{data?.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Location"><select required value={live.location} onChange={(e) => setLive({ ...live, location: e.target.value })}><option value="">Select…</option>{data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Activity"><select value={live.activity} onChange={(e) => setLive({ ...live, activity: e.target.value as ActivityType })}>{(Object.keys(ACTIVITY) as ActivityType[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label}</option>)}</select></Field>
          <Field label="Title"><input required value={live.title} onChange={(e) => setLive({ ...live, title: e.target.value })} placeholder="e.g. Extra support class" /></Field>
          <Field label="Length (minutes)"><input type="number" min={15} max={600} value={live.minutes} onChange={(e) => setLive({ ...live, minutes: Number(e.target.value) })} /></Field>
        </div>
        <div><button className="btn primary" disabled={act.busy}>Start now</button></div>
      </form>
      <h2>Recent &amp; upcoming</h2>
      {others.length === 0 ? <p className="muted">Nothing else in the last 7 / next 14 days.</p> : others.map(Card)}
    </Page>
  );
}
