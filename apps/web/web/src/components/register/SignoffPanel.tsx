import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, rpc } from '../../lib/api/rpc';
import { loadRegisterRows } from '../../lib/registerData';
import { fmtDateTime, saToday } from '../../lib/time';
import type { RegisterRow } from '../../lib/models';
import { ActivityBadge, Empty, ErrorBanner, Field, Loading, OkBanner, Pill } from '../ui';
import { Icon } from '../Icon';

type Signoff = { id: string; period_start: string; period_end: string; signed_at: string; note: string | null; revoked_at: string | null; revoke_reason: string | null; profiles: { full_name: string | null } | null };

/**
 * Second-level sign-off for one cohort and period (the old Sign-off page without its cohort dropdown).
 * A sign-off locks the days it covers, so it only ever covers days up to today: upcoming sessions stay open for the facilitators.
 */
export function SignoffPanel({ cohortId, from, to, onChanged }: { cohortId: string; from: string; to: string; onChanged?: () => void }) {
  const { profile } = useAuth();
  const today = saToday();
  const end = to > today ? today : to;
  const [note, setNote] = useState('');
  const { data, error, loading, reload } = useLoad(async () => {
    const [rows, signoffs] = await Promise.all([
      end >= from ? loadRegisterRows(cohortId, from, end) : Promise.resolve([] as RegisterRow[]),
      query<Signoff[]>(supabase.from('signoffs').select('id, period_start, period_end, signed_at, note, revoked_at, revoke_reason, profiles!signoffs_signed_by_fkey(full_name)').eq('cohort_id', cohortId).order('signed_at', { ascending: false })),
    ]);
    const bySession = new Map<string, { id: string; title: string; date: string; type: RegisterRow['activity_type']; total: number; verified: number; marked: number; locked: boolean }>();
    for (const r of rows) {
      const s = bySession.get(r.session_id) ?? { id: r.session_id, title: r.title, date: r.session_date, type: r.activity_type, total: 0, verified: 0, marked: 0, locked: false };
      s.total++;
      if (r.verified || !r.status) s.verified++;   // a missing row is auto-filled as absent at sign-off, so there is nothing to verify
      if (r.status) s.marked++;
      if (r.locked) s.locked = true;
      bySession.set(r.session_id, s);
    }
    return { sessions: [...bySession.values()].sort((a, b) => a.date.localeCompare(b.date)), signoffs };
  }, [cohortId, from, end]);
  const act = useAction();

  const sessions = data?.sessions ?? [];
  const pending = sessions.filter((s) => s.verified < s.total);
  const alreadySigned = sessions.length > 0 && sessions.every((s) => s.locked);
  const activeSignoffs = (data?.signoffs ?? []).filter((s) => !s.revoked_at);
  const changed = () => { reload(); onChanged?.(); };

  const signoff = () => { if (!window.confirm('Sign off this period? Attendance and sessions in it will be LOCKED. Upcoming sessions after today are not affected.')) return;
    act.run(async () => { await rpc('sign_off_period', { p_cohort: cohortId, p_start: from, p_end: end, p_note: note || null }); setNote(''); changed(); }, 'Period signed off and locked.'); };
  const reopen = (id: string) => { const reason = window.prompt('Reason for reopening (min 10 characters):'); if (!reason) return;
    act.run(async () => { await rpc('revoke_signoff', { p_id: id, p_reason: reason }); changed(); }, 'Period reopened. The reason is recorded.'); };

  if (end < from) return <Empty icon="calendar">This period has not started yet, so there is nothing to sign off.</Empty>;
  if (loading && !data) return <Loading />;
  return (
    <>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <p className="sub">Second-level sign-off for {from} → {end}. Every session in the period must first be verified by its facilitator or approved on the Approvals tab.</p>
      {sessions.length === 0 ? <Empty>No sessions in this period.</Empty> : (
        <div className="tablewrap"><table>
          <thead><tr><th>Date</th><th>Session</th><th>Marked</th><th>Verification</th><th /></tr></thead>
          <tbody>{sessions.map((s) => (
            <tr key={s.id} style={s.verified < s.total ? { background: '#fffbeb' } : undefined}>
              <td>{s.date}</td><td>{s.title} <ActivityBadge type={s.type} /></td><td>{s.marked}/{s.total}</td>
              <td>{s.locked ? <Pill tone="locked" icon="lock">Signed off</Pill> : s.verified === s.total ? <Pill tone="ok" icon="check">Verified</Pill> : <Pill tone="warn" icon="alert">{s.total - s.verified} not verified</Pill>}</td>
              <td><Link to={`/sessions/${s.id}`}>Roster</Link></td></tr>))}</tbody>
        </table></div>)}
      {sessions.length > 0 && !alreadySigned && (
        <div className="card stack" style={{ marginTop: 12, maxWidth: 560 }}>
          {pending.length > 0 && <p className="muted" style={{ margin: 0 }}>{pending.length} session(s) still have records waiting for approval. The database will refuse sign-off until they are approved.</p>}
          {end >= today && <p className="muted" style={{ margin: 0 }}>The period includes today, so no more sessions can be added for today after signing off. Sessions on later days are not affected.</p>}
          <Field label="Note (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div><button className="btn primary" disabled={act.busy} onClick={signoff}>Sign off {from} → {end}</button></div>
        </div>)}
      <h2>Sign-offs for this cohort</h2>
      {!data?.signoffs.length ? <p className="muted">None yet.</p> : (
        <div className="tablewrap"><table><thead><tr><th>Period</th><th>Signed by</th><th>When</th><th>Status</th></tr></thead>
          <tbody>{data.signoffs.map((s) => (
            <tr key={s.id}><td>{s.period_start} → {s.period_end}</td><td>{s.profiles?.full_name}</td><td>{fmtDateTime(s.signed_at)}</td>
              <td>{s.revoked_at ? <span className="muted">Reopened: {s.revoke_reason}</span> : <><Icon name="lock" /> Active {profile?.role === 'admin' && <button className="btn danger" onClick={() => reopen(s.id)}>Reopen (admin)</button>}</>}</td></tr>))}</tbody></table></div>)}
      {activeSignoffs.length > 0 && <p className="muted">Locked periods cannot be changed by anyone, including admins, until an admin reopens them with a recorded reason.</p>}
    </>
  );
}
