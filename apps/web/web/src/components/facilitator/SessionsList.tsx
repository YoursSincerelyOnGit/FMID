import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction } from '../../lib/useLoad';
import { useNow } from '../../lib/useNow';
import { query, rpc, write } from '../../lib/api/rpc';
import { dateOf, fmtDay, saToday, saTs, sessionPhase, sessionWindow, timeOf } from '../../lib/time';
import { ACTIVITY, METHOD_LABEL, type ActivityType, type SessionRow, type VerificationMethod } from '../../lib/models';
import { sessionStat, type SessionsData } from '../../lib/facilitatorData';
import { Icon } from '../Icon';
import { LocationPicker } from '../LocationPicker';
import { ActivityBadge, Empty, Field, Pill } from '../ui';

type EditForm = { title: string; location: string; activity: ActivityType; method: VerificationMethod; date: string; start: string; end: string };
type Verified = { sessions_done: number; sessions_skipped: number; records_verified: number };

/** Today, recent and upcoming sessions: check-in progress, approve-all, edit and delete. Logic unchanged from the old "Today's Sessions" page. */
export function SessionsList({ data, reload, act }: { data: SessionsData; reload: () => void; act: ReturnType<typeof useAction> }) {
  const { profile } = useAuth();
  const today = saToday();
  const now = useNow();
  const [editing, setEditing] = useState<string | null>(null);
  const [ef, setEf] = useState<EditForm | null>(null);
  const sessions = data.sessions;
  const phaseOf = (s: SessionRow) => sessionPhase(s, now);
  const todays = sessions.filter((s) => dateOf(s.starts_at) === today);
  const others = sessions.filter((s) => dateOf(s.starts_at) !== today);
  // The "Approve all" button exists ONLY when a finished session really has something waiting for approval.
  const endedWithPending = sessions.filter((s) => phaseOf(s) === 'ended' && sessionStat(data, s).pending > 0);
  const pendingFinished = endedWithPending.reduce((n, s) => n + sessionStat(data, s).pending, 0);

  const remove = (s: SessionRow) => { if (!window.confirm(`Delete "${s.title}"?`)) return; act.run(async () => { await write(supabase.from('sessions').delete().eq('id', s.id)); reload(); }); };
  const approveAll = () => act.run(async () => {
    const r = await rpc<Verified>('verify_sessions', { p_session_ids: endedWithPending.map((s) => s.id) });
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

  const card = (s: SessionRow) => {
    const st = sessionStat(data, s); const phase = phaseOf(s);
    const canEdit = s.facilitator_id === profile?.id && phase === 'scheduled' && !st.hasRows && new Date(s.starts_at).getTime() > now;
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
              <LocationPicker value={ef.location} onChange={(id) => setE('location', id)} fallback={{ id: s.location_id, name: s.locations?.name ?? 'Current location' }} />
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
    <>
      {pendingFinished > 0 && (
        <div className="card row between">
          <span><b>{pendingFinished}</b> record(s) waiting for your approval across finished sessions.</span>
          <button className="btn good" disabled={act.busy} onClick={approveAll}>Approve all finished sessions</button>
        </div>)}
      <h2>Today</h2>
      {todays.length === 0 ? <Empty icon="calendar">No sessions today.</Empty> : todays.map(card)}
      <h2>Recent &amp; upcoming</h2>
      {others.length === 0 ? <p className="muted">Nothing else in the last 7 / next 14 days.</p> : others.map(card)}
    </>
  );
}
