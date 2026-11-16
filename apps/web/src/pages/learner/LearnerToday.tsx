import { useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { getPosition, query, rpc, uploadFile } from '../../lib/api/rpc';
import { addDays, dateOf, fmtDay, fmtTime, saStart, saToday } from '../../lib/time';
import { METHOD_LABEL, STATUS_LABEL, type AttendanceRow, type SessionRow } from '../../lib/models';
import { ActivityBadge, Empty, ErrorBanner, Loading, Page, StatusPill } from '../../components/ui';

type Data = { sessions: SessionRow[]; mine: Record<string, AttendanceRow> };

export default function LearnerToday() {
  const { profile } = useAuth();
  const today = saToday();
  const { data, error, loading, reload, setData } = useLoad<Data>(async () => {
    if (!profile?.cohort_id) return { sessions: [], mine: {} };
    const sessions = await query<SessionRow[]>(
      supabase.from('sessions').select('*, locations(name)').eq('cohort_id', profile.cohort_id)
        .gte('starts_at', saStart(today)).lt('starts_at', saStart(addDays(today, 15))).order('starts_at'));
    const ids = sessions.map((s) => s.id);
    const att = ids.length
      ? await query<AttendanceRow[]>(supabase.from('attendance').select('*').eq('learner_id', profile.id).in('session_id', ids))
      : [];
    return { sessions, mine: Object.fromEntries(att.map((a) => [a.session_id, a])) };
  }, [profile?.id, profile?.cohort_id]);
  const act = useAction();
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const evidenceFor = useRef<string | null>(null);

  if (!profile) return null;
  if (!profile.cohort_id) return <Page title="Today"><Empty>You are not assigned to a cohort yet. Ask your programme administrator.</Empty></Page>;
  if (loading && !data) return <Loading what="Loading your schedule…" />;

  const put = (a: AttendanceRow) => setData((d) => (d ? { ...d, mine: { ...d.mine, [a.session_id]: a } } : d)); // optimistic: show it instantly

  const checkIn = (s: SessionRow) => { setBusyId(s.id); act.run(async () => {
    const pos = await getPosition();
    put(await rpc<AttendanceRow>('mark_attendance', { p_session_id: s.id, p_lat: pos.coords.latitude, p_lng: pos.coords.longitude }));
  }).finally(() => setBusyId(null)); };

  const submitEvidence = (file: File) => { const sid = evidenceFor.current; if (!sid) return; setBusyId(sid); act.run(async () => {
    const path = await uploadFile('evidence', profile.id, file);
    put(await rpc<AttendanceRow>('submit_evidence', { p_session_id: sid, p_evidence_path: path }));
  }).finally(() => setBusyId(null)); };

  const sessions = data?.sessions ?? [];
  const todays = sessions.filter((s) => dateOf(s.starts_at) === today);
  const later = sessions.filter((s) => dateOf(s.starts_at) > today);

  return (
    <Page title="Today" sub="Your scheduled activity, where it takes place, and your check-in.">
      <ErrorBanner msg={error ?? act.error} />
      <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) submitEvidence(f); e.target.value = ''; }} />
      {todays.length === 0 ? <Empty>No sessions scheduled for today.</Empty> : todays.map((s) => {
        const mine = data?.mine[s.id];
        return (
          <div key={s.id} className="card row between" style={{ alignItems: 'flex-start' }}>
            <div>
              <h3>{s.title}</h3>
              <ActivityBadge type={s.activity_type} />
              <p className="muted" style={{ margin: '8px 0 0' }}>📍 {s.locations?.name} · ⏰ {fmtTime(s.starts_at)} – {fmtTime(s.ends_at)}<br />Check-in: {METHOD_LABEL[s.verification_method]}</p>
            </div>
            <div style={{ textAlign: 'right' }}>
              {mine ? (<>
                <StatusPill status={mine.status} label={STATUS_LABEL[mine.status]} />
                <div className="muted">{mine.facilitator_verified_at ? '✓ Verified' : 'Pending verification'}</div>
              </>) : s.verification_method === 'manual' ? <span className="muted">Your facilitator marks attendance</span>
                : !s.is_active ? <span className="muted">Check-in not open yet</span>
                : s.verification_method === 'evidence'
                  ? <button className="btn good" disabled={busyId === s.id} onClick={() => { evidenceFor.current = s.id; fileRef.current?.click(); }}>{busyId === s.id ? 'Uploading…' : 'Upload proof'}</button>
                  : <button className="btn good" disabled={busyId === s.id} onClick={() => checkIn(s)}>{busyId === s.id ? 'Checking in…' : 'Check in'}</button>}
            </div>
          </div>
        );
      })}
      <h2>Coming up (next 14 days)</h2>
      {later.length === 0 ? <p className="muted">Nothing scheduled.</p> : (
        <div className="tablewrap"><table><tbody>
          {later.map((s) => (
            <tr key={s.id}><td>{fmtDay(dateOf(s.starts_at))}</td><td>{fmtTime(s.starts_at)} – {fmtTime(s.ends_at)}</td><td>{s.title}</td><td><ActivityBadge type={s.activity_type} /></td><td>{s.locations?.name}</td></tr>
          ))}
        </tbody></table></div>
      )}
      <p><button className="btn noprint" onClick={reload}>Refresh</button></p>
    </Page>
  );
}
