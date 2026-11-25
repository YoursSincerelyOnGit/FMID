import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, rpc, uploadFile } from '../../lib/api/rpc';
import type { LeaveBalance } from '../../lib/models';
import { Empty, ErrorBanner, Field, Loading, OkBanner, Page, StatusPill } from '../../components/ui';

type LeaveType = { id: string; name: string; code: string; category: 'ordinary' | 'extended'; requires_attachment: boolean; manager_only?: boolean };
type Req = { id: string; starts_on: string; ends_on: string; working_days: number; half_day: boolean; status: string; reason: string | null; decision_note: string | null; leave_types: { name: string } | null };

export default function LearnerLeave() {
  const { profile } = useAuth();
  const { data, error, loading, reload } = useLoad(async () => {
    const [types, balances, reqs] = await Promise.all([
      query<LeaveType[]>(supabase.from('leave_types').select('id, name, code, category, requires_attachment, manager_only').eq('is_active', true).order('name'))
        .then((ts) => ts.filter((t) => !t.manager_only)),   // Unpaid Leave is recorded by a manager, never requested
      query<LeaveBalance[]>(supabase.from('leave_balances').select('*').eq('learner_id', profile!.id)),
      query<Req[]>(supabase.from('leave_requests').select('id, starts_on, ends_on, working_days, half_day, status, reason, decision_note, leave_types(name)').eq('learner_id', profile!.id).order('starts_on', { ascending: false })),
    ]);
    return { types, balances, reqs };
  }, [profile?.id]);
  const act = useAction();
  const [typeId, setTypeId] = useState(''); const [start, setStart] = useState(''); const [end, setEnd] = useState('');
  const [reason, setReason] = useState(''); const [file, setFile] = useState<File | null>(null); const [half, setHalf] = useState(false);
  /** Which pop-up the buttons on the top right have opened (null = none). */
  const [view, setView] = useState<'request' | 'requests' | null>(null);

  if (loading && !data) return <Loading />;
  const type = data?.types.find((t) => t.id === typeId);
  const ordinary = (data?.balances ?? []).filter((b) => b.category === 'ordinary');
  const typeBal = data?.balances.find((b) => b.leave_type_id === typeId);
  const extended = (data?.balances ?? []).filter((b) => b.category === 'extended');

  const submit = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    const path = file ? await uploadFile('leave-documents', profile!.id, file) : null;
    await rpc('request_leave', { p_type: typeId, p_start: start, p_end: half ? start : end, p_reason: reason || null, p_attachment_path: path, p_half_day: half });
    setTypeId(''); setStart(''); setEnd(''); setReason(''); setFile(null); setHalf(false); setView('requests'); reload();
  }, 'Leave request sent to your manager.'); };

  return (
    <Page title="My Leave" actions={<>
      <button className="btn hover-dark" onClick={() => setView('request')}>Request leave</button>
      <button className="btn hover-dark" onClick={() => setView('requests')}>My requests{data?.reqs.some((r) => r.status === 'pending') ? ` (${data.reqs.filter((r) => r.status === 'pending').length} pending)` : ''}</button>
    </>}>
      {/* below the header (not in it) so the buttons stay on the top right */}
      <p className="sub" style={{ marginTop: -8 }}>Working days only (weekends and public holidays are not counted). Annual and sick leave build up from the days you attend; balances update when a manager approves.</p>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <LeavePopup title={view === 'request' ? 'Request leave' : 'My requests'} open={view != null} onClose={() => setView(null)}>
        <ErrorBanner msg={act.error} /><OkBanner msg={act.ok} />
        {view === 'request' && (
        <form onSubmit={submit} className="stack">
          <Field label="Leave type"><select required value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            <option value="">Select…</option>{data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}{t.category === 'extended' ? ' (extended)' : ''}</option>)}</select></Field>
          {typeBal && type?.category === 'ordinary' && (
            <div className="muted">Available: {Math.max(0, typeBal.remaining_days - typeBal.pending_days)} day(s){typeBal.expires_on ? `, to be taken by ${typeBal.expires_on}` : ''}</div>)}
          <label className="row"><input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} /> Half day: I come to work for part of the day (for example, I leave early)</label>
          <div className="grid2">
            <Field label={half ? 'Date' : 'From'}><input type="date" required max={typeBal?.expires_on ?? undefined} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            {!half && <Field label="To"><input type="date" required min={start} max={typeBal?.expires_on ?? undefined} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>}
          </div>
          {half && <div className="muted">Uses ½ day of leave. Check in as usual for the sessions you attend; the sessions you miss show as on leave.</div>}
          <Field label="Reason (optional)"><textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Field label={`Supporting document ${type?.requires_attachment ? '(required)' : '(optional)'} — PDF/JPG/PNG, max 5 MB`}>
            <input type="file" accept="application/pdf,image/jpeg,image/png" required={!!type?.requires_attachment} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <button className="btn primary" disabled={act.busy}>{act.busy ? 'Sending…' : 'Send request'}</button>
        </form>)}
        {view === 'requests' && (<>
        {!data?.reqs.length ? <Empty>No leave requests yet.</Empty> : (
          <div className="tablewrap"><table>
            <thead><tr><th>Type</th><th>Dates</th><th>Days</th><th>Status</th><th /></tr></thead>
            <tbody>{data.reqs.map((r) => (
              <tr key={r.id}><td>{r.leave_types?.name}</td><td>{r.half_day ? `${r.starts_on} (half day)` : `${r.starts_on} → ${r.ends_on}`}</td><td>{r.working_days}</td>
                <td><StatusPill status={r.status} />{r.decision_note && <div className="muted">{r.decision_note}</div>}</td>
                <td>{r.status === 'pending' && <button className="btn" onClick={() => act.run(async () => { await rpc('cancel_leave', { p_id: r.id }); reload(); })}>Cancel</button>}</td></tr>))}</tbody>
          </table></div>)}</>)}
      </LeavePopup>
      <div className="grid3">
        {ordinary.map((b) => (
          <div key={b.leave_type_id} className="card"><h3>{b.name}</h3>
            <div style={{ fontSize: 28, fontWeight: 700 }}>{b.remaining_days}<span className="muted"> / {b.entitled_days} days {b.accrual_days_worked ? 'earned' : 'this year'}</span></div>
            <div className="muted">Taken {b.taken_days} · Pending {b.pending_days}</div>
            <AbsenceInfo b={b} />
            {b.accrual_days_worked != null && <AccrualInfo b={b} />}</div>))}
      </div>
      {extended.length > 0 && (<><h2>Extended leave</h2><div className="grid3">
        {extended.map((b) => <div key={b.leave_type_id} className="card"><h3>{b.name}</h3><div className="muted">Does not use your ordinary balance. Taken {b.taken_days} day(s) · Pending {b.pending_days}</div></div>)}</div></>)}
    </Page>
  );
}

/** A pop-up window over the page (the browser's own <dialog>): closes with ✕, the Esc key, or a click outside it. */
function LeavePopup({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="popup" aria-label={title} onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="popup-body">
        <div className="row between"><h2 style={{ margin: 0 }}>{title}</h2>
          <button type="button" className="btn" aria-label="Close" onClick={onClose}>✕</button></div>
        {open && children}
      </div>
    </dialog>
  );
}

/** Built-up leave: how it is earned, when the next day comes, and when what is left expires. */
function AccrualInfo({ b }: { b: LeaveBalance }) {
  const per = b.accrual_days_worked!;
  const toNext = Math.ceil((Math.floor(b.days_worked / per) + 1) * per - b.days_worked);
  return (
    <div className="muted" style={{ marginTop: 6 }}>
      1 day per {per} days worked · {b.days_worked} worked · next day after {toNext} more
      {b.expires_on && <div style={b.expired ? { color: 'var(--danger, #b42318)' } : undefined}>{b.expired ? `Expired on ${b.expires_on}` : `Use by ${b.expires_on} (6 months after your cohort ends)`}</div>}
    </div>
  );
}

/** Absent without a valid reason: each day is 1 automatic unpaid leave day, taken off this balance (Annual Leave). */
function AbsenceInfo({ b }: { b: LeaveBalance }) {
  if (!b.absent_days) return null;
  return (
    <div style={{ marginTop: 6, color: '#b42318' }}>
      Absent without a valid reason: {b.absent_days} day(s), counted as unpaid leave and taken off this balance.
      {b.unpaid_owed_days > 0 && <div><b>{b.unpaid_owed_days} unpaid day(s) still owed</b>: they come off the next days you earn.</div>}
      <div className="muted">Approved leave for that day, or a corrected attendance mark, gives the day back.</div>
    </div>
  );
}
