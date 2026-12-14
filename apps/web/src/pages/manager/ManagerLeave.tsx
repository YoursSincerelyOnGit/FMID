import { loadLeaveHistory } from '../../lib/api/leave';
import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAction, useLoad } from '../../lib/useLoad';
import { openPrivateFile, query, rpc } from '../../lib/api/rpc';
import type { LeaveBalance } from '../../lib/models';
import { Empty, ErrorBanner, Loading, OkBanner, Page, Pill, StatusPill } from '../../components/ui';

type Req = { id: string; learner_id: string; leave_type_id: string; starts_on: string; ends_on: string; working_days: number; reason: string | null;
  attachment_path: string | null; needs_sick_certificate: boolean; status: string; decision_note: string | null; decided_at: string | null;
  profiles: { full_name: string | null } | null; leave_types: { name: string; category: string } | null };
const selectFields = (field: string) => `id, learner_id, leave_type_id, starts_on, ends_on, working_days, reason, attachment_path, ${field} status, decision_note, decided_at, profiles!leave_requests_learner_id_fkey(full_name), leave_types(name, category)`;

export default function ManagerLeave() {
  const { data, error, loading, reload } = useLoad(async () => {
    const [pending, decided, balances] = await Promise.all([
      loadLeaveHistory<Req>((field) => supabase.from('leave_requests').select(selectFields(field)).eq('status', 'pending').order('created_at')),
      loadLeaveHistory<Req>((field) => supabase.from('leave_requests').select(selectFields(field)).in('status', ['approved', 'rejected']).order('decided_at', { ascending: false }).limit(25)),
      query<LeaveBalance[]>(supabase.from('leave_balances').select('*')),
    ]);
    return { pending: pending.rows, decided: decided.rows, balances };
  }, []);
  const act = useAction();
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (loading && !data) return <Loading />;
  if (error && !data) return <><ErrorBanner msg={error} /><button className="btn" onClick={reload}>Retry</button></>;
  const bal = (r: Req) => data?.balances.find((b) => b.learner_id === r.learner_id && b.leave_type_id === r.leave_type_id);
  const decide = (r: Req, d: 'approved' | 'rejected') => act.run(async () => { await rpc('decide_leave', { p_id: r.id, p_decision: d, p_note: notes[r.id] || null }); reload(); }, `Request ${d}.`);

  return (
    <Page title="Leave approvals" sub="Approving also corrects any 'absent' marks already recorded in unsigned periods.">
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      {!data?.pending.length ? <Empty icon="checkCircle">No pending requests.</Empty> : data.pending.map((r) => { const b = bal(r); return (
        <div key={r.id} className="card">
          <div className="row between"><strong>{r.profiles?.full_name}</strong><span>{r.leave_types?.name} · {r.starts_on} → {r.ends_on} · {r.working_days} working day(s)</span></div>
          {b && r.leave_types?.category === 'ordinary' && <div className="muted">Balance: {b.remaining_days} of {b.annual_days} days left (pending {b.pending_days})</div>}
          {r.reason && <p style={{ margin: '6px 0' }}>“{r.reason}”</p>}
          {r.needs_sick_certificate && <Pill tone="warn">Awaiting medical certificate</Pill>}
          {r.attachment_path && <button className="btn" onClick={() => openPrivateFile('leave-documents', r.attachment_path!).catch((e) => act.setError(e.message))}>View document</button>}
          <div className="row" style={{ marginTop: 8 }}>
            <input style={{ flex: 1, minWidth: 200 }} placeholder="Note to learner (optional)" value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
            <button className="btn good" disabled={act.busy || r.needs_sick_certificate} onClick={() => decide(r, 'approved')}>Approve</button>
            <button className="btn danger" disabled={act.busy} onClick={() => decide(r, 'rejected')}>Reject</button>
          </div>
        </div>); })}
      <h2>Recently decided</h2>
      <div className="tablewrap"><table><thead><tr><th>Learner</th><th>Type</th><th>Dates</th><th>Days</th><th>Decision</th></tr></thead>
        <tbody>{data?.decided.map((r) => <tr key={r.id}><td>{r.profiles?.full_name}</td><td>{r.leave_types?.name}</td><td>{r.starts_on} → {r.ends_on}</td><td>{r.working_days}</td><td><StatusPill status={r.status} />{r.decision_note && <div className="muted">{r.decision_note}</div>}</td></tr>)}</tbody></table></div>
    </Page>
  );
}
