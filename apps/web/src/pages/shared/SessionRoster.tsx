import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { openPrivateFile, query, rpc, uploadFile } from '../../lib/api/rpc';
import { useNow } from '../../lib/useNow';
import { fmtDateTime, sessionPhase, sessionWindow } from '../../lib/time';
import { METHOD_LABEL, STATUS_LABEL, type AttendanceRow, type AttendanceStatus, type SessionRow } from '../../lib/models';
import { ActivityBadge, ErrorBanner, Loading, OkBanner, Page, Pill, StatusPill } from '../../components/ui';

type Learner = { id: string; full_name: string | null; email: string | null };

export default function SessionRoster() {
  const { id } = useParams();
  const { profile } = useAuth();
  const canEdit = profile?.role === 'facilitator' || profile?.role === 'admin';
  const { data, error, loading, reload } = useLoad(async () => {
    const session = await query<SessionRow>(supabase.from('sessions').select('*, cohorts(name), locations(name)').eq('id', id!).single());
    const [learners, att] = await Promise.all([
      query<Learner[]>(supabase.from('profiles').select('id, full_name, email').eq('cohort_id', session.cohort_id).eq('role', 'learner').eq('is_active', true).order('full_name')),
      query<AttendanceRow[]>(supabase.from('attendance').select('*').eq('session_id', id!)),
    ]);
    return { session, learners, att: Object.fromEntries(att.map((a) => [a.learner_id, a])) as Record<string, AttendanceRow> };
  }, [id]);
  const act = useAction();
  const now = useNow();
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ status: 'present' as AttendanceStatus, method: 'manual' as 'manual' | 'evidence', reason: '', file: null as File | null });

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBanner msg={error ?? 'Session not found.'} />;
  const { session: s, learners, att } = data;
  const rows = Object.values(att);
  const locked = rows.some((a) => a.locked_at);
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
      actions={<Link to={profile?.role === 'facilitator' ? '/facilitator' : '/register'}>← Back</Link>}>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <div className="row" style={{ marginBottom: 12 }}>
        <ActivityBadge type={s.activity_type} /><Pill>{METHOD_LABEL[s.verification_method]}</Pill>
        {phase === 'open' ? <Pill tone="ok">Check-in open</Pill> : phase === 'ended' ? <Pill>Session ended</Pill> : <Pill>Check-in closed</Pill>}
        {manualEnd && <Pill tone="info">Ends when you end it</Pill>}
        {locked && <Pill tone="locked" icon="lock">Signed off</Pill>}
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
      <div className="tablewrap"><table>
        <thead><tr><th>Learner</th><th>Status</th><th>How / when</th><th>Review</th>{canEdit && <th />}</tr></thead>
        <tbody>{learners.map((l) => { const a = att[l.id]; const needs = !!a && !a.facilitator_verified_at; return (
          <tr key={l.id} style={needs ? { background: '#fffbeb' } : undefined}>
            <td><strong>{l.full_name}</strong><div className="muted">{l.email}</div></td>
            <td>{a ? <StatusPill status={a.status} label={STATUS_LABEL[a.status]} /> : <span className="muted">Not marked</span>}</td>
            <td>{a ? (<>{METHOD_LABEL[a.verification_method_used ?? 'system']}{a.distance_meters != null && ` · ${Math.round(a.distance_meters)} m`}
              <div className="muted">{fmtDateTime(a.marked_at)}</div>{a.note && <div className="muted">“{a.note}”</div>}
              {filesOf(a).map((p, i, all) => <button key={p} className="btn" onClick={() => openPrivateFile('evidence', p).catch((e) => act.setError(e.message))}>{all.length > 1 ? `File ${i + 1}` : 'View file'}</button>)}</>) : '—'}</td>
            <td>{needs ? (<div className="stack"><Pill tone="warn" icon="alert">Needs review</Pill>{canEdit && !locked && <button className="btn good" disabled={act.busy} onClick={() => approve(a)}>Approve</button>}</div>) : a ? <span className="muted">✓</span> : ''}</td>
            {canEdit && <td>{!locked && (editing === l.id ? (
              <div className="stack" style={{ minWidth: 230 }}>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as AttendanceStatus })}>{(Object.keys(STATUS_LABEL) as AttendanceStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}</select>
                <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as 'manual' | 'evidence' })}><option value="manual">Manual (reason required)</option><option value="evidence">Evidence (upload proof)</option></select>
                <input placeholder="Reason (min 10 characters)" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
                {form.method === 'evidence' && <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setForm({ ...form, file: e.target.files?.[0] ?? null })} />}
                <div className="row"><button className="btn primary" disabled={act.busy} onClick={() => mark(l.id)}>Save</button><button className="btn" onClick={() => setEditing(null)}>Cancel</button></div>
              </div>) : <button className="btn" onClick={() => setEditing(l.id)}>{needs ? 'Reject / correct' : a ? 'Correct' : 'Mark'}</button>)}</td>}
          </tr>); })}
          {learners.length === 0 && <tr><td colSpan={5} className="muted">No active learners in this cohort.</td></tr>}</tbody>
      </table></div>
    </Page>
  );
}
