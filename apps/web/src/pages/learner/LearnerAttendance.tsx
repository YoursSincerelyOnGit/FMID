import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLoad } from '../../lib/useLoad';
import { query } from '../../lib/api/rpc';
import { addDays, dateOf, fmtDateTime, monthRange, saStart, saToday } from '../../lib/time';
import { METHOD_LABEL, STATUS_LABEL, type AttendanceRow, type SessionRow } from '../../lib/models';
import { ActivityBadge, Empty, ErrorBanner, Field, Loading, Page, Pill, StatusPill } from '../../components/ui';

type Row = AttendanceRow & { sessions: SessionRow };

export default function LearnerAttendance() {
  const { profile } = useAuth();
  const [month, setMonth] = useState(saToday().slice(0, 7));
  const [day, setDay] = useState('');
  const { data, error, loading } = useLoad<Row[]>(async () => {
    const { first, last } = day ? { first: day, last: day } : monthRange(`${month}-01`);
    const rows = await query<Row[]>(
      supabase.from('attendance').select('*, sessions!inner(id, title, activity_type, starts_at, ends_at)')
        .eq('learner_id', profile!.id).gte('sessions.starts_at', saStart(first)).lt('sessions.starts_at', saStart(addDays(last, 1))));
    return rows.sort((a, b) => a.sessions.starts_at.localeCompare(b.sessions.starts_at));
  }, [month, day, profile?.id]);

  const count = (s: string) => (data ?? []).filter((r) => r.status === s).length;
  return (
    <Page title="My attendance" sub="Spot a mistake? Tell your facilitator.">
      <div className="card row">
        <Field label="Month"><input type="month" value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); setDay(''); }} /></Field>
        <Field label="Specific date"><input type="date" value={day} onChange={(e) => { setDay(e.target.value); if (e.target.value) setMonth(e.target.value.slice(0, 7)); }} /></Field>
      </div>
      <ErrorBanner msg={error} />
      {loading ? <Loading /> : error ? null : !data?.length ? <Empty icon="clipboard">No attendance records for this {day ? 'date' : 'month'}.</Empty> : (<>
        <div className="row" style={{ marginBottom: 12 }}>
          {(['present', 'late', 'absent', 'on_leave'] as const).map((s) => <span key={s}><StatusPill status={s} label={`${STATUS_LABEL[s]}: ${count(s)}`} /></span>)}
        </div>
        <div className="tablewrap"><table>
          <thead><tr><th>Date</th><th>Session</th><th>Status</th><th>How</th><th>Sign-off</th></tr></thead>
          <tbody>{data.map((r) => (
            <tr key={r.id}>
              <td>{dateOf(r.sessions.starts_at)}</td>
              <td>{r.sessions.title}<br /><ActivityBadge type={r.sessions.activity_type} /></td>
              <td><StatusPill status={r.status} label={STATUS_LABEL[r.status]} /></td>
              <td>{METHOD_LABEL[r.verification_method_used ?? 'system']}<div className="muted">{fmtDateTime(r.marked_at)}</div></td>
              <td>{r.locked_at ? <Pill tone="locked" icon="lock">Signed off</Pill> : r.facilitator_verified_at ? <Pill tone="ok" icon="check">Verified</Pill> : <Pill tone="info">Pending</Pill>}</td>
            </tr>))}</tbody>
        </table></div></>)}
    </Page>
  );
}
