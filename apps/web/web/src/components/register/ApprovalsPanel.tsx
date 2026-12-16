import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAction, useLoad } from '../../lib/useLoad';
import { openPrivateFile, query, rpc } from '../../lib/api/rpc';
import { addDays, fmtDateTime, saStart } from '../../lib/time';
import type { ActivityType } from '../../lib/models';
import { ActivityBadge, Empty, ErrorBanner, Loading, OkBanner, Pill, StatusPill } from '../ui';

type SessionBits = { id: string; title: string; starts_at: string; ends_at: string; activity_type: ActivityType; cohort_id: string };
type Pend = { id: string; session_id: string; learner_id: string; status: string; note: string | null; evidence_path: string | null; evidence_paths: string[] | null; marked_at: string; locked_at: string | null; sessions: SessionBits | SessionBits[] | null };

/**
 * Attendance records waiting for verification: learners who asked to be marked present from outside the venue.
 * Approve one record, or all records of a session. To change a status, open the session roster.
 */
export function ApprovalsPanel({ cohortId, from, to, onChanged }: { cohortId: string; from: string; to: string; onChanged?: () => void }) {
  const { data, error, loading, reload } = useLoad(async () => {
    const rows = await query<Pend[]>(supabase.from('attendance')
      .select('id, session_id, learner_id, status, note, evidence_path, evidence_paths, marked_at, locked_at, sessions!inner(id, title, starts_at, ends_at, activity_type, cohort_id)')
      .is('facilitator_verified_at', null).eq('sessions.cohort_id', cohortId)
      .gte('sessions.starts_at', saStart(from)).lt('sessions.starts_at', saStart(addDays(to, 1))).order('marked_at'));
    const ids = [...new Set(rows.map((r) => r.learner_id))];
    const names = ids.length ? await query<{ id: string; full_name: string | null }[]>(supabase.from('profiles').select('id, full_name').in('id', ids)) : [];
    return { rows, names: Object.fromEntries(names.map((n) => [n.id, n.full_name])) as Record<string, string | null> };
  }, [cohortId, from, to]);
  const act = useAction();

  const groups = useMemo(() => {
    const map = new Map<string, { s: SessionBits; items: Pend[] }>();
    for (const r of data?.rows ?? []) {
      const s = Array.isArray(r.sessions) ? r.sessions[0] : r.sessions; if (!s) continue;
      (map.get(s.id) ?? map.set(s.id, { s, items: [] }).get(s.id)!).items.push(r);
    }
    return [...map.values()].sort((a, b) => a.s.starts_at.localeCompare(b.s.starts_at));
  }, [data]);

  const done = () => { reload(); onChanged?.(); };
  const approve = (id: string) => act.run(async () => { await rpc('approve_attendance', { p_attendance_id: id }); done(); }, 'Approved.');
  const approveSession = (s: SessionBits, items: Pend[]) => act.run(async () => {
    if (new Date(s.ends_at).getTime() <= Date.now()) await rpc('verify_sessions', { p_session_ids: [s.id] });   // also records absentees for the finished session
    else await Promise.all(items.filter((i) => !i.locked_at).map((i) => rpc('approve_attendance', { p_attendance_id: i.id })));
    done();
  }, 'All records in this session approved.');
  const files = (a: Pend) => [...new Set([...(a.evidence_paths ?? []), ...(a.evidence_path ? [a.evidence_path] : [])])];

  if (loading && !data) return <Loading />;
  return (
    <>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <p className="sub">Learners who asked to be marked present from outside the venue. Check the reason and any evidence, then approve. To change a status instead, open the session roster.</p>
      {groups.length === 0 ? <Empty icon="check">Nothing is waiting for approval in this period.</Empty> : groups.map(({ s, items }) => (
        <div key={s.id} className="card">
          <div className="row between">
            <div><strong>{s.title}</strong> <ActivityBadge type={s.activity_type} /><div className="muted">{fmtDateTime(s.starts_at)} · {items.length} record(s)</div></div>
            <div className="row"><Link to={`/sessions/${s.id}`}>Open roster</Link>
              <button className="btn good" disabled={act.busy || items.every((i) => i.locked_at)} onClick={() => approveSession(s, items)}>Approve all</button></div>
          </div>
          <div className="tablewrap" style={{ marginTop: 10 }}><table>
            <thead><tr><th>Learner</th><th>Claimed</th><th>Reason</th><th>Evidence</th><th /></tr></thead>
            <tbody>{items.map((i) => (
              <tr key={i.id}>
                <td>{data?.names[i.learner_id] ?? 'Unknown'}</td><td><StatusPill status={i.status} /></td><td>{i.note ?? <span className="muted">No reason given</span>}</td>
                <td>{files(i).length === 0 ? <span className="muted">None</span> : files(i).map((p, n) => <button key={p} type="button" className="linkbtn" style={{ marginRight: 8 }} onClick={() => act.run(() => openPrivateFile('evidence', p))}>File {n + 1}</button>)}</td>
                <td>{i.locked_at ? <Pill tone="locked" icon="lock">Signed off</Pill> : <button className="btn good" disabled={act.busy} onClick={() => approve(i.id)}>Approve</button>}</td>
              </tr>))}</tbody></table></div>
        </div>))}
    </>
  );
}
