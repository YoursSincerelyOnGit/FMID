import { Link, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useLoad';
import { query } from '../../lib/api/rpc';
import { dateOf, fmtDateTime } from '../../lib/time';
import { METHOD_LABEL, STATUS_LABEL, type AttendanceRow, type SessionRow } from '../../lib/models';
import { ErrorBanner, Loading, Page, Pill, StatusPill } from '../../components/ui';

type Row = AttendanceRow & { sessions: SessionRow };
type Ev = { id: number; created_at: string; from_status: string | null; to_status: string; source: string; reason: string | null; actor_id: string | null };

export default function LearnerHistory() {
  const { id } = useParams();
  const { data, error, loading } = useLoad(async () => {
    const [p, att, ev, leave] = await Promise.all([
      query<{ full_name: string | null; email: string | null }>(supabase.from('profiles').select('full_name, email').eq('id', id!).single()),
      query<Row[]>(supabase.from('attendance').select('*, sessions(id, title, activity_type, starts_at)').eq('learner_id', id!)),
      query<Ev[]>(supabase.from('attendance_events').select('*').eq('learner_id', id!).order('created_at', { ascending: false }).limit(100)),
      query<{ id: string; leave_type: string; starts_on: string; ends_on: string; working_days: number }[]>(supabase.from('leave_register').select('id, leave_type, starts_on, ends_on, working_days').eq('learner_id', id!)),
    ]);
    return { p, att: att.sort((a, b) => b.sessions.starts_at.localeCompare(a.sessions.starts_at)), ev, leave };
  }, [id]);
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBanner msg={error} />;
  return (
    <Page title={data.p.full_name ?? 'Learner'} sub={data.p.email ?? ''} actions={<Link to="/register">← Register</Link>}>
      <h2>Attendance</h2>
      <div className="tablewrap"><table><thead><tr><th>Date</th><th>Session</th><th>Status</th><th>How</th><th>Verified</th></tr></thead>
        <tbody>{data.att.map((a) => <tr key={a.id}><td>{dateOf(a.sessions.starts_at)}</td><td>{a.sessions.title}</td><td><StatusPill status={a.status} label={STATUS_LABEL[a.status]} /></td><td>{METHOD_LABEL[a.verification_method_used ?? 'system']}{a.note && <div className="muted">{a.note}</div>}</td><td>{a.locked_at ? <Pill tone="locked" icon="lock">Signed off</Pill> : a.facilitator_verified_at ? <Pill tone="ok" icon="check">Verified</Pill> : <Pill tone="info">Pending</Pill>}</td></tr>)}</tbody></table></div>
      <h2>Approved leave</h2>
      {data.leave.length === 0 ? <p className="muted">None.</p> : <div className="tablewrap"><table><tbody>{data.leave.map((l) => <tr key={l.id}><td>{l.leave_type}</td><td>{l.starts_on} → {l.ends_on}</td><td>{l.working_days} day(s)</td></tr>)}</tbody></table></div>}
      <h2>Audit trail (corrections &amp; verification)</h2>
      <div className="tablewrap"><table><thead><tr><th>When</th><th>Change</th><th>Source</th><th>Reason</th></tr></thead>
        <tbody>{data.ev.map((e) => <tr key={e.id}><td>{fmtDateTime(e.created_at)}</td><td>{e.from_status ? `${e.from_status} → ` : ''}{e.to_status}</td><td>{e.source}</td><td>{e.reason}</td></tr>)}</tbody></table></div>
    </Page>
  );
}
