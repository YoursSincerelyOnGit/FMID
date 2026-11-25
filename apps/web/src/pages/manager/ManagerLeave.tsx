import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAction, useLoad } from '../../lib/useLoad';
import { openPrivateFile, query, rpc } from '../../lib/api/rpc';
import type { LeaveBalance } from '../../lib/models';
import { Empty, ErrorBanner, Field, Loading, OkBanner, Page, StatusPill } from '../../components/ui';

type Req = { id: string; learner_id: string; leave_type_id: string; starts_on: string; ends_on: string; working_days: number; half_day: boolean; reason: string | null;
  attachment_path: string | null; status: string; decision_note: string | null; decided_at: string | null;
  profiles: { full_name: string | null } | null; leave_types: { name: string; category: string } | null };
type ManagerOnlyType = { id: string; name: string; only_after_type_id: string | null; manager_only: boolean };
type Learner = { id: string; full_name: string | null };
const SEL = 'id, learner_id, leave_type_id, starts_on, ends_on, working_days, half_day, reason, attachment_path, status, decision_note, decided_at, profiles!leave_requests_learner_id_fkey(full_name), leave_types(name, category)';

export default function ManagerLeave() {
  const { data, error, loading, reload } = useLoad(async () => {
    const [pending, decided, balances, types, learners] = await Promise.all([
      query<Req[]>(supabase.from('leave_requests').select(SEL).eq('status', 'pending').order('created_at')),
      query<Req[]>(supabase.from('leave_requests').select(SEL).in('status', ['approved', 'rejected']).order('decided_at', { ascending: false }).limit(25)),
      query<LeaveBalance[]>(supabase.from('leave_balances').select('*')),
      query<ManagerOnlyType[]>(supabase.from('leave_types').select('id, name, only_after_type_id, manager_only').eq('is_active', true).order('name'))
        .then((ts) => ts.filter((t) => t.manager_only)),
      query<Learner[]>(supabase.from('profiles').select('id, full_name').eq('role', 'learner').eq('is_active', true).order('full_name')),
    ]);
    return { pending, decided, balances, types, learners };
  }, []);
  const act = useAction();
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (loading && !data) return <Loading />;
  const bal = (r: Req) => data?.balances.find((b) => b.learner_id === r.learner_id && b.leave_type_id === r.leave_type_id);
  const decide = (r: Req, d: 'approved' | 'rejected') => act.run(async () => { await rpc('decide_leave', { p_id: r.id, p_decision: d, p_note: notes[r.id] || null }); reload(); }, `Request ${d}.`);

  return (
    <Page title="Leave Approvals" sub="Approving also corrects any 'absent' marks already recorded in unsigned periods.">
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      {!data?.pending.length ? <Empty>No pending requests.</Empty> : data.pending.map((r) => { const b = bal(r); return (
        <div key={r.id} className="card">
          <div className="row between"><strong>{r.profiles?.full_name}</strong><span>{r.leave_types?.name} · {r.half_day ? `${r.starts_on} · half day (works part of the day)` : `${r.starts_on} → ${r.ends_on} · ${r.working_days} working day(s)`}</span></div>
          {b && r.leave_types?.category === 'ordinary' && <div className="muted">Balance: {b.remaining_days} of {b.entitled_days} days {b.accrual_days_worked ? `earned (${b.days_worked} days worked)` : 'this year'} left, pending {b.pending_days}{b.expires_on ? ` · expires ${b.expires_on}` : ''}
            {b.absent_days > 0 && <span style={{ color: '#b42318' }}> · {b.absent_days} unexplained absence(s) taken off{b.unpaid_owed_days > 0 ? `, ${b.unpaid_owed_days} day(s) owed` : ''}</span>}</div>}
          {r.reason && <p style={{ margin: '6px 0' }}>“{r.reason}”</p>}
          {r.attachment_path && <button className="btn" onClick={() => openPrivateFile('leave-documents', r.attachment_path!).catch((e) => act.setError(e.message))}>View document</button>}
          <div className="row" style={{ marginTop: 8 }}>
            <input style={{ flex: 1, minWidth: 200 }} placeholder="Note to learner (optional)" value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
            <button className="btn good" disabled={act.busy} onClick={() => decide(r, 'approved')}>Approve</button>
            <button className="btn danger" disabled={act.busy} onClick={() => decide(r, 'rejected')}>Reject</button>
          </div>
        </div>); })}
      {data?.types.map((t) => <RecordManagerLeave key={t.id} type={t} learners={data.learners} balances={data.balances} act={act} onDone={reload} />)}
      <h2>Recently decided</h2>
      <div className="tablewrap"><table><thead><tr><th>Learner</th><th>Type</th><th>Dates</th><th>Days</th><th>Decision</th></tr></thead>
        <tbody>{data?.decided.map((r) => <tr key={r.id}><td>{r.profiles?.full_name}</td><td>{r.leave_types?.name}</td><td>{r.half_day ? `${r.starts_on} (half day)` : `${r.starts_on} → ${r.ends_on}`}</td><td>{r.working_days}</td><td><StatusPill status={r.status} />{r.decision_note && <div className="muted">{r.decision_note}</div>}</td></tr>)}</tbody></table></div>
    </Page>
  );
}

/** Unpaid Leave (manager-only types): recorded here for a learner, approved at once. The days stay Absent in attendance. */
function RecordManagerLeave({ type, learners, balances, act, onDone }: {
  type: ManagerOnlyType; learners: Learner[]; balances: LeaveBalance[]; act: ReturnType<typeof useAction>; onDone: () => void;
}) {
  const [learner, setLearner] = useState(''); const [start, setStart] = useState(''); const [end, setEnd] = useState(''); const [reason, setReason] = useState('');
  const [half, setHalf] = useState(false);
  const after = type.only_after_type_id ? balances.find((b) => b.learner_id === learner && b.leave_type_id === type.only_after_type_id) : undefined;
  const left = after ? Math.max(0, after.remaining_days - after.pending_days) : 0;
  const blocked = left >= (half ? 0.5 : 1);   // enough annual leave left to cover it instead
  const submit = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    await rpc('record_leave', { p_learner: learner, p_type: type.id, p_start: start, p_end: half ? start : end, p_reason: reason || null, p_half_day: half });
    setLearner(''); setStart(''); setEnd(''); setReason(''); setHalf(false); onDone();
  }, `${type.name} recorded. The days stay Absent in attendance.`); };
  return (
    <>
      <h2>Record {type.name.toLowerCase()}</h2>
      <form onSubmit={submit} className="card stack" style={{ maxWidth: 620 }}>
        <div className="muted">Only managers can record this; learners cannot request it. The days stay <b>Absent</b> in attendance and do not build up leave.
          {type.only_after_type_id && <> It can only be recorded once the learner's {after?.name ?? 'annual leave'} is used up.</>}</div>
        <Field label="Learner"><select required value={learner} onChange={(e) => setLearner(e.target.value)}>
          <option value="">Select…</option>{learners.map((l) => <option key={l.id} value={l.id}>{l.full_name ?? l.id}</option>)}</select></Field>
        {after && <div style={blocked ? { color: '#b42318' } : undefined}>
          {after.name} left: {left} day(s){blocked ? ` — ${type.name} can only be recorded once this is used up.` : ' — used up.'}</div>}
        <label className="row"><input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} /> Half day (the learner works part of the day)</label>
        <div className="grid2">
          <Field label={half ? 'Date' : 'From'}><input type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          {!half && <Field label="To"><input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>}
        </div>
        <Field label="Reason (optional)"><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <div><button className="btn primary" disabled={act.busy || blocked}>Record {type.name.toLowerCase()}</button></div>
      </form>
    </>
  );
}
