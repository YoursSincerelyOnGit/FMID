import { loadLeaveHistory } from '../../lib/api/leave';
import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, rpc, uploadFile } from '../../lib/api/rpc';
import type { LeaveBalance } from '../../lib/models';
import { Empty, ErrorBanner, Field, Loading, Modal, OkBanner, Page, StatusPill } from '../../components/ui';

type LeaveType = { id: string; name: string; code: string; category: 'ordinary' | 'extended'; requires_attachment: boolean };
type Req = { id: string; starts_on: string; ends_on: string; working_days: number; status: string; reason: string | null; decision_note: string | null; attachment_path: string | null; needs_sick_certificate: boolean; leave_types: { name: string; code: string } | null };

export default function LearnerLeave() {
  const { profile } = useAuth();
  const { data, error, loading, reload } = useLoad(async () => {
    const [types, balances, reqs] = await Promise.all([
      query<LeaveType[]>(supabase.from('leave_types').select('id, name, code, category, requires_attachment').eq('is_active', true).order('name')),
      query<LeaveBalance[]>(supabase.from('leave_balances').select('*').eq('learner_id', profile!.id)),
      loadLeaveHistory<Req>((field) => supabase.from('leave_requests').select(`id, starts_on, ends_on, working_days, status, reason, decision_note, attachment_path, ${field} leave_types(name, code)`).eq('learner_id', profile!.id).order('starts_on', { ascending: false })),
    ]);
    return { types, balances, reqs: reqs.rows, certificatesAvailable: reqs.certificatesAvailable };
  }, [profile?.id]);
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [typeId, setTypeId] = useState(''); const [start, setStart] = useState(''); const [end, setEnd] = useState('');
  const [reason, setReason] = useState(''); const [file, setFile] = useState<File | null>(null);

  const [attaching, setAttaching] = useState<Req | null>(null);
  const [document, setDocument] = useState<File | null>(null);
  const attachment = useAction();
  const isSick = data?.certificatesAvailable && data.types.find((t) => t.id === typeId)?.code.toUpperCase() === 'SL';
  const preview = useLoad(async () => {
    if (!open || !start || !end || start > end) return null;
    const [days, required] = await Promise.all([
      rpc<number>('working_days_between', { a: start, b: end }),
      isSick ? rpc<boolean>('sick_leave_document_required', { p_start: start, p_end: end }) : Promise.resolve(false),
    ]);
    return { start, end, isSick, days, required };
  }, [open, start, end, isSick]);
  const estimate = preview.data?.start === start && preview.data.end === end && preview.data.isSick === isSick ? preview.data : null;

  if (loading && !data) return <Loading />;
  if (error && !data) return <><ErrorBanner msg={error} /><button className="btn" onClick={reload}>Retry</button></>;
  const type = data?.types.find((t) => t.id === typeId);
  const canRequest = Boolean(data?.types.length);
  const ordinary = (data?.balances ?? []).filter((b) => b.category === 'ordinary');
  const extended = (data?.balances ?? []).filter((b) => b.category === 'extended');

  const submit = (e: SyntheticEvent) => { e.preventDefault(); if (!type) return; act.run(async () => {
    const path = file ? await uploadFile('leave-documents', profile!.id, file) : null;
    await rpc('request_leave', { p_type: typeId, p_start: start, p_end: end, p_reason: reason || null, p_attachment_path: path });
    setTypeId(''); setStart(''); setEnd(''); setReason(''); setFile(null); reload(); setOpen(false);
  }, 'Leave request sent to your manager.'); };
  return (
    <Page title="My leave" sub="Leave is counted in working days for each calendar year."
      actions={<button className="btn primary" disabled={!canRequest} onClick={() => { act.setError(null); setOpen(true); }}>Request leave</button>}>
      <ErrorBanner msg={error ?? (open ? null : act.error)} /><OkBanner msg={act.ok ?? attachment.ok} />
      {data && !canRequest && <Empty icon="calendar">No active leave types are available. Ask an administrator to add or activate a leave type in Leave settings.</Empty>}
      <div className="grid3 leave-balances">
        {ordinary.map((b) => (
          <div key={b.leave_type_id} className="card"><h3>{b.name}</h3>
            {b.counts_against_balance && <div><strong>{b.remaining_days}</strong><span className="muted"> / {b.annual_days} days left</span></div>}
            <div className="muted">Approved {b.taken_days} · Pending {b.pending_days}</div></div>))}
      </div>
      {extended.length > 0 && (<><h2>Extended leave</h2><div className="grid3 leave-balances">
        {extended.map((b) => <div key={b.leave_type_id} className="card"><h3>{b.name}</h3><div className="muted">Approved {b.taken_days} day(s) · Pending {b.pending_days}</div></div>)}</div></>)}

      <Modal open={open} onClose={() => { setOpen(false); setFile(null); }} title="Request leave">
      <form onSubmit={submit} className="stack">
        <ErrorBanner msg={act.error} />
        <Field label="Leave type"><select required disabled={!canRequest} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          <option value="">{canRequest ? 'Select…' : 'No active leave types'}</option>{data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}{t.category === 'extended' ? ' (extended)' : ''}</option>)}</select></Field>
        <div className="grid2">
          <Field label="From"><input type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="To"><input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        {estimate && <p className="muted" role="status">{estimate.days} working {estimate.days === 1 ? 'day' : 'days'} · weekends and public holidays excluded</p>}
        {isSick && <p>{estimate?.required ? 'A medical certificate is needed before approval. You can add it after submitting.' : 'A certificate is required for sick leave on a Monday, a Friday or two consecutive working days.'}</p>}
        <Field label="Reason (optional)"><textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Field label={`${isSick ? 'Medical certificate (can be added later)' : `Supporting document ${type?.requires_attachment ? '(required)' : '(optional)'}`} — PDF/JPG/PNG, max 5 MB`}>
          <input type="file" accept="application/pdf,image/jpeg,image/png" required={!isSick && !!type?.requires_attachment} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <button className="btn primary" disabled={act.busy || !type}>{act.busy ? 'Sending…' : 'Send request'}</button>
      </form>
      </Modal>

      <Modal open={!!attaching} onClose={() => { setAttaching(null); setDocument(null); attachment.setError(null); }} title="Add medical certificate">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (!attaching || !document) return;
          attachment.run(async () => {
            const path = await uploadFile('leave-documents', profile!.id, document);
            await rpc('attach_leave_document', { p_id: attaching.id, p_path: path });
            reload(); setAttaching(null); setDocument(null);
          }, 'Certificate added.');
        }}>
          <ErrorBanner msg={attachment.error} />
          <Field label="Medical certificate — PDF/JPG/PNG, max 5 MB"><input type="file" accept="application/pdf,image/jpeg,image/png" required onChange={(e) => setDocument(e.target.files?.[0] ?? null)} /></Field>
          <button className="btn primary" disabled={attachment.busy}>Save certificate</button>
        </form>
      </Modal>

      <h2>My requests</h2>
      {!data?.reqs.length ? <Empty icon="calendar">No leave requests yet.</Empty> : (
        <div className="tablewrap"><table>
          <thead><tr><th>Type</th><th>Dates</th><th>Days</th><th>Status</th><th /></tr></thead>
          <tbody>{data.reqs.map((r) => (
            <tr key={r.id}><td>{r.leave_types?.name}</td><td>{r.starts_on} → {r.ends_on}</td><td>{r.working_days}</td>
              <td><StatusPill status={r.status} />{r.status === 'pending' && r.needs_sick_certificate && <div className="muted">Awaiting medical certificate</div>}{r.decision_note && <div className="muted">{r.decision_note}</div>}</td>
              <td>{r.status === 'pending' && <div className="row">
                {data.certificatesAvailable && r.leave_types?.code.toUpperCase() === 'SL' && !r.attachment_path && <button className="btn" onClick={() => setAttaching(r)}>Add certificate</button>}
                <button className="btn quiet" disabled={act.busy} onClick={() => act.run(async () => { await rpc('cancel_leave', { p_id: r.id }); reload(); })}>Cancel request</button>
              </div>}</td></tr>))}</tbody>
        </table></div>)}
    </Page>
  );
}
