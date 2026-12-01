import { useState, type CSSProperties, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { useAutoRefresh, useNow } from '../../lib/useNow';
import { query, rpc, write } from '../../lib/api/rpc';
import { addDays, dateOf, fmtDay, saStart, saToday, saTs, sessionPhase, sessionWindow, timeOf } from '../../lib/time';
import { ACTIVITY, METHOD_LABEL, type ActivityType, type SessionRow, type VerificationMethod } from '../../lib/models';
import { Icon } from '../../components/Icon';
import { ActivityBadge, Empty, ErrorBanner, Field, Loading, OkBanner, Page, Pill } from '../../components/ui';

type Att = { session_id: string; status: string; facilitator_verified_at: string | null };
type Opt = { id: string; name: string };
type Result = { sessions_done: number; sessions_skipped: number; records_verified: number };
type EditForm = { title: string; location: string; activity: ActivityType; method: VerificationMethod; date: string; start: string; end: string };

export default function FacilitatorToday() {
  const { profile } = useAuth();
  const today = saToday();
  const { data, error, loading, reload } = useLoad(async () => {
    await rpc('sweep_sessions').catch(() => undefined);   // closes finished sessions and records absentees (safety net for the cron job)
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
  const now = useNow();
  useAutoRefresh(reload);
  const [live, setLive] = useState({ cohort: '', location: '', title: '', activity: 'other' as ActivityType, minutes: '' as number | '' });
  const [editing, setEditing] = useState<string | null>(null);
  const [ef, setEf] = useState<EditForm | null>(null);

  if (loading && !data) return <Loading />;
  const sessions = data?.sessions ?? [];
  const phaseOf = (s: SessionRow) => sessionPhase(s, now);
  const stat = (s: SessionRow) => {
    const rows = (data?.att ?? []).filter((a) => a.session_id === s.id);
    const here = rows.filter((a) => a.status === 'present' || a.status === 'late').length;
    const expected = (data?.learners ?? []).filter((l) => l.cohort_id === s.cohort_id).length;
    // only learner claims from outside the venue (uploaded evidence) are "pending"; GPS, system and facilitator-made rows are verified automatically
    return { here, expected, hasRows: rows.length > 0, pending: rows.filter((a) => !a.facilitator_verified_at).length };
  };
  const todays = sessions.filter((s) => dateOf(s.starts_at) === today);
  const others = sessions.filter((s) => dateOf(s.starts_at) !== today);
  // The "Approve all" button exists ONLY when a finished session really has something waiting for approval.
  const endedWithPending = sessions.filter((s) => phaseOf(s) === 'ended' && stat(s).pending > 0);
  const pendingFinished = endedWithPending.reduce((n, s) => n + stat(s).pending, 0);

  const startLive = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    await rpc('start_live_session', { p_cohort: live.cohort, p_location: live.location, p_title: live.title, p_activity: live.activity, p_minutes: live.minutes === '' ? null : live.minutes });
    setLive({ ...live, title: '' }); reload();
  }); };
  const remove = (s: SessionRow) => { if (!window.confirm(`Delete "${s.title}"?`)) return; act.run(async () => { await write(supabase.from('sessions').delete().eq('id', s.id)); reload(); }); };
  const approveAll = () => act.run(async () => {
    const r = await rpc<Result>('verify_sessions', { p_session_ids: endedWithPending.map((s) => s.id) });
    act.setOk(`${r.records_verified} record(s) approved across ${r.sessions_done} finished session(s)${r.sessions_skipped ? ` (${r.sessions_skipped} skipped: still running or already signed off)` : ''}.`);
    reload();
  });

  // ---- edit a session (only before it starts; the database enforces the same rule) ----
  const startEdit = (s: SessionRow) => {
    act.setError(null); setEditing(s.id);
    setEf({ title: s.title, location: s.location_id, activity: s.activity_type, method: s.verification_method, date: dateOf(s.starts_at), start: timeOf(s.starts_at), end: timeOf(s.ends_at) });
  };
  const saveEdit = (s: SessionRow) => { if (!ef) return; act.run(async () => {
    if (!s.open_ended && ef.end <= ef.start) throw new Error('End time must be after the start time.');
    if (saTs(ef.date, ef.start) <= new Date().toISOString()) throw new Error('The new start time must be in the future. A session that has started can no longer be moved.');
    const patch: Record<string, unknown> = {
      title: ef.title.trim() || ACTIVITY[ef.activity].label, activity_type: ef.activity, location_id: ef.location,
      verification_method: ef.method, starts_at: saTs(ef.date, ef.start),
      ...(s.open_ended ? {} : { ends_at: saTs(ef.date, ef.end) }),   // open-ended sessions keep their safety cap (set by the database)
    };
    const rows = await query<{ id: string }[]>(supabase.from('sessions').update(patch).eq('id', s.id).select('id'));
    if (!rows.length) throw new Error('You can only edit sessions that you created.');
    setEditing(null); setEf(null); reload();
  }, 'Session updated.'); };
  const setE = <K extends keyof EditForm>(k: K, v: EditForm[K]) => setEf((p) => (p ? { ...p, [k]: v } : p));

  const Card = (s: SessionRow) => {
    const st = stat(s); const phase = phaseOf(s);
    const canEdit = s.facilitator_id === profile?.id && phase === 'scheduled' && !st.hasRows && new Date(s.starts_at).getTime() > now;
    const locs = data?.locations.some((l) => l.id === s.location_id) ? data.locations : [...(data?.locations ?? []), { id: s.location_id, name: s.locations?.name ?? 'Current location' }];
    return (
      <div key={s.id} className="card session" style={{ '--bar': ACTIVITY[s.activity_type]?.bg } as CSSProperties}>
        <div className="row between">
          <div>
            <h3>{s.title} {s.is_live && <Pill tone="live">Live</Pill>} {phase === 'open' ? <Pill tone="ok">Check-in open</Pill> : phase === 'ended' ? <Pill>Ended</Pill> : <Pill>Scheduled</Pill>}</h3>
            <ActivityBadge type={s.activity_type} />
            <div className="meta"><span><Icon name="folder" />{s.cohorts?.name}</span><span><Icon name="pin" />{s.locations?.name}</span><span><Icon name="calendar" />{fmtDay(dateOf(s.starts_at))}</span><span><Icon name="clock" />{sessionWindow(s)}</span></div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{st.here}<span className="muted"> / {st.expected} here</span></div>
            {st.pending > 0 && <Pill tone="warn" icon="alert">{st.pending} to review</Pill>}
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              {canEdit && editing !== s.id && <button className="btn" onClick={() => startEdit(s)}>Edit</button>}
              <Link to={`/sessions/${s.id}`}><button className="btn primary">Open roster</button></Link>
              {!st.hasRows && <button className="btn danger" onClick={() => remove(s)}>Delete</button>}
            </div>
          </div>
        </div>
        {editing === s.id && ef && (
          <div className="stack" style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <strong>Edit session</strong>
            <div className="grid3">
              <Field label="Title"><input value={ef.title} onChange={(e) => setE('title', e.target.value)} /></Field>
              <Field label="Location"><select value={ef.location} onChange={(e) => setE('location', e.target.value)}>{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
              <Field label="Activity type"><select value={ef.activity} onChange={(e) => setE('activity', e.target.value as ActivityType)}>{(Object.keys(ACTIVITY) as ActivityType[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label}</option>)}</select></Field>
              <Field label="How attendance is verified"><select value={ef.method} onChange={(e) => setE('method', e.target.value as VerificationMethod)}>
                {(['geofence', 'placement_site', 'evidence', 'manual'] as const).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select></Field>
              <Field label="Date"><input type="date" min={today} value={ef.date} onChange={(e) => setE('date', e.target.value)} /></Field>
              <Field label="Start time"><input type="time" value={ef.start} onChange={(e) => setE('start', e.target.value)} /></Field>
              {!s.open_ended && <Field label="End time"><input type="time" value={ef.end} onChange={(e) => setE('end', e.target.value)} /></Field>}
            </div>
            <div className="row"><button className="btn primary" disabled={act.busy} onClick={() => saveEdit(s)}>Save changes</button><button className="btn" onClick={() => { setEditing(null); setEf(null); }}>Cancel</button></div>
          </div>)}
      </div>); };

  return (
    <Page title="Today's Sessions" sub="Learners who check in at the venue are recorded automatically. You only review learners who ask to be marked present from somewhere else.">
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      {pendingFinished > 0 && (
        <div className="card row between">
          <span><b>{pendingFinished}</b> record(s) waiting for your approval across finished sessions.</span>
          <button className="btn good" disabled={act.busy} onClick={approveAll}>Approve all finished sessions</button>
        </div>)}
      {todays.length === 0 ? <Empty>No sessions today.</Empty> : todays.map(Card)}
      <h2>Start a drop-in (live) session</h2>
      <form onSubmit={startLive} className="card stack">
        <div className="grid3">
          <Field label="Cohort"><select required value={live.cohort} onChange={(e) => setLive({ ...live, cohort: e.target.value })}><option value="">Select…</option>{data?.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Location"><select required value={live.location} onChange={(e) => setLive({ ...live, location: e.target.value })}><option value="">Select…</option>{data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Activity"><select value={live.activity} onChange={(e) => setLive({ ...live, activity: e.target.value as ActivityType })}>{(Object.keys(ACTIVITY) as ActivityType[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label}</option>)}</select></Field>
          <Field label="Title"><input required value={live.title} onChange={(e) => setLive({ ...live, title: e.target.value })} placeholder="e.g. Extra support class" /></Field>
          <Field label="Length in minutes (optional)"><input type="number" min={15} max={600} placeholder="Blank = until I end it" value={live.minutes} onChange={(e) => setLive({ ...live, minutes: e.target.value === '' ? '' : Number(e.target.value) })} /></Field>
        </div>
        <div><button className="btn primary" disabled={act.busy}>Start now</button></div>
      </form>
      <h2>Recent &amp; upcoming</h2>
      {others.length === 0 ? <p className="muted">Nothing else in the last 7 / next 14 days.</p> : others.map(Card)}
    </Page>
  );
}
