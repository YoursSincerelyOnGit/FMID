import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { openPrivateFile, query, rpc, uploadFile } from '../../lib/api/rpc';
import { useNow } from '../../lib/useNow';
import { dateOf, fmtDateTime, sessionPhase, sessionWindow } from '../../lib/time';
import { allPages, signerSelect, type Signer } from '../../lib/registerData';
import { METHOD_LABEL, STATUS_LABEL, type AttendanceRow, type AttendanceStatus, type SessionRow } from '../../lib/models';
import { ActivityBadge, ErrorBanner, Loading, OkBanner, Page, Pill, StatusPill } from '../../components/ui';

type Learner = { learner_id: string; full_name: string | null };

export default function SessionRoster() {
  const { id } = useParams();
  const { state } = useLocation();
  const { profile } = useAuth();
  const canEdit = profile?.role === 'facilitator' || profile?.role === 'admin';
  const { data, error, loading, reload } = useLoad(async () => {
    const session = await query<SessionRow>(supabase.from('sessions').select('*, cohorts(name), locations(name)').eq('id', id!).single());
    const day = dateOf(session.starts_at);
    const [learners, att, signature, locked] = await Promise.all([
      allPages((first, last) => query<Learner[]>(supabase.rpc('register_rows', { p_cohort: session.cohort_id, p_start: day, p_end: day })
        .eq('session_id', session.id).order('full_name').order('learner_id').range(first, last))),
      allPages((first, last) => query<AttendanceRow[]>(supabase.from('attendance').select('*').eq('session_id', session.id).order('id').range(first, last))),
      query<Signer | null>(supabase.from('session_signoffs').select(signerSelect).eq('session_id', session.id).maybeSingle()),
      rpc<boolean>('is_period_signed', { p_cohort: session.cohort_id, p_date: day }),
    ]);
    return { session, learners, signature, locked, att: Object.fromEntries(att.map((a) => [a.learner_id, a])) as Record<string, AttendanceRow> };
  }, [id]);
  const act = useAction();
  const now = useNow();
  const [selection, setSelection] = useState<string[]>([]);
  const [bulkReason, setBulkReason] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ status: 'present' as AttendanceStatus, method: 'manual' as 'manual' | 'evidence', reason: '', file: null as File | null });

  if (loading && data?.session.id !== id) return <Loading />;
  if (!data || data.session.id !== id) return <ErrorBanner msg={error ?? 'Session not found.'} />;
  const { session: s, learners, att, locked, signature } = data;
  const rows = Object.values(att);
  const selected = new Set(selection.filter((id) => learners.some((l) => l.learner_id === id)));
  const bulkRequiresReason = [...selected].some((id) => Boolean(att[id]));
  const markSelected = (status: 'present' | 'absent') => act.run(async () => {
    await rpc('staff_mark_roster', { p_session_id: s.id, p_learner_ids: [...selected], p_status: status, p_reason: bulkReason.trim() || null });
    setSelection([]); setBulkReason(''); reload();
  }, `Marked ${selected.size} ${status}.`);
  const phase = sessionPhase(s, now);
  const ended = phase === 'ended';
  // only learner claims from outside the venue (uploaded evidence) need review; GPS, system and facilitator-made rows are verified automatically
  const pending = rows.filter((a) => !a.facilitator_verified_at);
  const filesOf = (a: AttendanceRow) => [...new Set([...(a.evidence_paths ?? []), ...(a.evidence_path ? [a.evidence_path] : [])])];
  const approve = (a: AttendanceRow) => act.run(async () => { await rpc('approve_attendance', { p_attendance_id: a.id }); reload(); }, 'Approved.');
  // after the session: verify_session also records absentees; while it runs we can only approve the pending rows one by one
  const approveAll = () => act.run(async () => {
    if (ended) await rpc<number>('verify_session', { p_session_id: s.id });
    else await Promise.all(pending.map((a) => rpc('approve_attendance', { p_attendance_id: a.id })));
    reload();
  }, 'All pending records approved.');
  const manualEnd = s.is_live || s.open_ended;

  const mark = (learnerId: string) => act.run(async () => {
    const path = form.method === 'evidence' && form.file ? await uploadFile('evidence', learnerId, form.file) : undefined;
    await rpc('staff_mark_attendance', { p_session_id: s.id, p_learner_id: learnerId, p_status: form.status, p_method: form.method, p_reason: form.reason, p_evidence_path: path ?? null });
    setEditing(null); setForm({ ...form, reason: '', file: null }); reload();
  }, 'Saved.');

  return (
    <Page title={s.title} sub={`${s.cohorts?.name} · ${s.locations?.name} · ${fmtDateTime(s.starts_at)} · ${sessionWindow(s)}`}
      actions={<Link to={state?.verificationUrl ?? (profile?.role === 'facilitator' ? '/facilitator' : '/register')}>← Back</Link>}>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <div className="row" style={{ marginBottom: 12 }}>
        <ActivityBadge type={s.activity_type} /><Pill>{METHOD_LABEL[s.verification_method]}</Pill>
        {phase === 'open' ? <Pill tone="ok">Check-in open</Pill> : phase === 'ended' ? <Pill>Session ended</Pill> : <Pill>Check-in closed</Pill>}
        {s.open_ended && !ended && <Pill tone="info">Ends when you end it</Pill>}
        {locked && <Pill tone="locked" icon="lock">Signed off</Pill>}
      </div>
      <div className="card row between">
        <div><strong>Facilitator sign-off</strong>
          {signature ? <div>{signature.profiles?.full_name ?? 'Signed'} · {fmtDateTime(signature.signed_at)}</div>
            : <div className="muted">{locked ? 'Manager locked this period before roster signatures were introduced.'
              : pending.length ? 'Review pending claims first.'
              : new Date(s.ends_at).getTime() > now ? 'Available after the session ends.'
              : 'Review the roster before signing. Unmarked learners will be recorded as absent or on approved leave.'}</div>}
        </div>
        {canEdit && !locked && !signature && new Date(s.ends_at).getTime() <= now && pending.length === 0 &&
          <button className="btn primary" disabled={act.busy || loading || !!error} onClick={() => act.run(async () => {
            await rpc('sign_off_session', { p_session_id: s.id }); reload();
          }, 'Roster signed off.')}>Sign off roster</button>}
      </div>
      {canEdit && !locked && (
        <div className="card row">
          {(!ended || manualEnd) && (
            <button className={`btn ${s.is_active && manualEnd ? 'primary' : ''}`} disabled={act.busy} onClick={() => act.run(async () => { await rpc('set_session_window', { p_session_id: s.id, p_open: !s.is_active }); reload(); })}>
              {s.is_active ? (manualEnd ? 'End session' : 'Close check-in') : 'Open check-in'}</button>)}
          {/* nothing pending = no approve button at all */}
          {pending.length > 0 && (
            <button className="btn good" disabled={act.busy} onClick={approveAll}>Approve all {pending.length} pending</button>)}
          <span className="muted">
            {pending.length > 0 ? `${pending.length} learner(s) asked to be marked present from another place. Check their reason and files, then approve or correct.` : 'Nothing to approve. Check-ins at the venue are recorded automatically.'}
          </span>
        </div>)}
      {canEdit && !locked && learners.length > 0 && <div className="card stack">
        <div className="row">
          <label className="row"><input type="checkbox" checked={selected.size === learners.length} onChange={(e) => setSelection(e.target.checked ? learners.map((l) => l.learner_id) : [])} /> Select all learners</label>
          <span className="muted">{selected.size} selected</span>
          <button className="btn primary" disabled={!selected.size || act.busy || loading || (bulkRequiresReason && bulkReason.trim().length < 10)} onClick={() => markSelected('present')}>Mark present</button>
          <button className="btn" disabled={!selected.size || act.busy || loading || (bulkRequiresReason && bulkReason.trim().length < 10)} onClick={() => markSelected('absent')}>Mark absent</button>
        </div>
        {selected.size > 0 && <label className="f">Reason {bulkRequiresReason ? '(required for corrections, min 10 characters)' : '(optional)'}<input value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} /></label>}
      </div>}
      <div className="tablewrap"><table>
        <thead><tr>{canEdit && !locked && <th>Select</th>}<th>Learner</th><th>Status</th><th>How / when</th><th>Review</th>{canEdit && <th />}</tr></thead>
        <tbody>{learners.map((l) => { const a = att[l.learner_id]; const needs = !!a && !a.facilitator_verified_at; return (
          <tr key={l.learner_id} style={needs ? { background: '#fffbeb' } : undefined}>
            {canEdit && !locked && <td><input type="checkbox" aria-label={`Select ${l.full_name ?? 'learner'}`} checked={selected.has(l.learner_id)} onChange={(e) => {
              const checked = e.target.checked;
              setSelection((ids) => checked ? [...ids, l.learner_id] : ids.filter((id) => id !== l.learner_id));
            }} /></td>}
            <td><strong>{l.full_name}</strong></td>
            <td>{a ? <StatusPill status={a.status} label={STATUS_LABEL[a.status]} /> : <span className="muted">Not marked</span>}</td>
            <td>{a ? (<>{METHOD_LABEL[a.verification_method_used ?? 'system']}{a.distance_meters != null && ` · ${Math.round(a.distance_meters)} m`}
              <div className="muted">{fmtDateTime(a.marked_at)}</div>{a.note && <div className="muted">“{a.note}”</div>}
              {filesOf(a).map((p, i, all) => <button key={p} className="btn" onClick={() => openPrivateFile('evidence', p).catch((e) => act.setError(e.message))}>{all.length > 1 ? `File ${i + 1}` : 'View file'}</button>)}</>) : '—'}</td>
            <td>{needs ? (<div className="stack"><Pill tone="warn" icon="alert">Needs review</Pill>{canEdit && !locked && <button className="btn good" disabled={act.busy} onClick={() => approve(a)}>Approve</button>}</div>) : a ? <span className="muted">✓</span> : ''}</td>
            {canEdit && <td>{!locked && (editing === l.learner_id ? (
              <div className="stack" style={{ minWidth: 230 }}>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as AttendanceStatus })}>{(Object.keys(STATUS_LABEL) as AttendanceStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}</select>
                <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as 'manual' | 'evidence' })}><option value="manual">Manual</option><option value="evidence">Evidence</option></select>
                <input aria-label="Reason" placeholder={a || form.method === 'evidence' ? 'Reason (min 10 characters)' : 'Reason (optional)'} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
                {form.method === 'evidence' && <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setForm({ ...form, file: e.target.files?.[0] ?? null })} />}
                <div className="row"><button className="btn primary" disabled={act.busy || (Boolean(a || form.method === 'evidence') && form.reason.trim().length < 10) || (form.method === 'evidence' && !form.file)} onClick={() => mark(l.learner_id)}>Save</button><button className="btn" onClick={() => setEditing(null)}>Cancel</button></div>
              </div>) : <button className="btn" onClick={() => { setForm({ status: a?.status ?? 'present', method: 'manual', reason: '', file: null }); setEditing(l.learner_id); }}>{needs ? 'Reject / correct' : a ? 'Correct' : 'Mark'}</button>)}</td>}
          </tr>); })}
          {learners.length === 0 && <tr><td colSpan={4 + Number(canEdit) + Number(canEdit && !locked)} className="muted">No active learners in this cohort.</td></tr>}</tbody>
      </table></div>
    </Page>
  );
}
