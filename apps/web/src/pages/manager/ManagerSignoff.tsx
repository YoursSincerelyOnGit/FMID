import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { rpc } from '../../lib/api/rpc';
import { loadCohorts, loadRegister, validPeriod } from '../../lib/registerData';
import { dateOf, fmtDateTime, monthRange, saToday } from '../../lib/time';
import { useNow } from '../../lib/useNow';
import { ActivityBadge, CohortSelect, Empty, ErrorBanner, Field, Loading, OkBanner, Page, Pill } from '../../components/ui';

export default function ManagerSignoff() {
  const { profile } = useAuth();
  const facilitator = profile?.role === 'facilitator';
  const now = useNow();
  const today = saToday();
  const { pathname, search } = useLocation();
  const [filters, setFilters] = useSearchParams();
  const cohort = filters.get('cohort') ?? '';
  const from = filters.get('from') ?? monthRange(today).first;
  const to = filters.get('to') ?? today;
  const [note, setNote] = useState('');
  const [reopenId, setReopenId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const valid = validPeriod(from, to) && to <= today;
  const cohorts = useLoad(loadCohorts, []);
  const { data: result, error, loading, reload } = useLoad(
    () => cohort && valid ? loadRegister(cohort, from, to) : Promise.resolve(null),
    [cohort, from, to, valid],
  );
  const data = !error && result?.cohort === cohort && result.from === from && result.to === to ? result : null;
  const act = useAction();
  const setFilter = (key: string, value: string) => {
    setNote('');
    setReopenId(null);
    act.setError(null);
    act.setOk(null);
    setFilters({ cohort, from, to, [key]: value }, { replace: true });
  };
  const sessions = data?.sessions ?? [];
  const stats = new Map<string, { marked: number; pending: number }>();
  for (const row of data?.rows ?? []) {
    const counts = stats.get(row.session_id) ?? { marked: 0, pending: 0 };
    if (row.status) counts.marked++;
    if (row.status && !row.verified) counts.pending++;
    stats.set(row.session_id, counts);
  }
  const active = data?.signoffs.filter((s) => !s.revoked_at) ?? [];
  const overlap = active.some((s) => s.period_start <= to && s.period_end >= from);
  const waiting = sessions.filter((s) => !s.session_signoffs).length;
  const open = sessions.some((s) => new Date(s.ends_at).getTime() > now);

  const signoff = () => {
    if (!window.confirm(`Sign off attendance from ${from} to ${to}? This locks every session and attendance record in the period.`)) return;
    act.run(async () => {
      await rpc('sign_off_period', { p_cohort: cohort, p_start: from, p_end: to, p_note: note || null });
      setNote('');
      reload();
    }, 'Period signed off and locked.');
  };

  return (
    <Page title={facilitator ? 'Attendance Verification' : 'Manager Sign-off'}
      sub={facilitator ? 'Open each finished roster, review exceptions and sign off attendance.' : 'Review facilitator signatures and lock a cohort’s attendance for the selected period.'}>
      <div className="card grid3">
        <Field label="Cohort"><CohortSelect cohorts={cohorts.data ?? []} value={cohort} onChange={(value) => setFilter('cohort', value)} /></Field>
        <Field label="From"><input type="date" max={today} value={from} onChange={(e) => setFilter('from', e.target.value)} /></Field>
        <Field label="To"><input type="date" min={from} max={today} value={to} onChange={(e) => setFilter('to', e.target.value)} /></Field>
      </div>
      <ErrorBanner msg={error ?? act.error ?? cohorts.error} /><OkBanner msg={act.ok} />
      {!cohort ? <Empty>Pick a cohort.</Empty> : !valid ? <Empty>Choose a date range ending on or before today.</Empty> :
        loading && !data ? <Loading /> : data && <>
          {sessions.length === 0 ? <Empty icon="calendar">No sessions in this period.</Empty> : (
            <div className="tablewrap"><table>
              <thead><tr><th>Date</th><th>Session</th><th>Marked</th><th>Facilitator sign-off</th><th>Roster</th></tr></thead>
              <tbody>{sessions.map((s) => {
                const day = dateOf(s.starts_at);
                const locked = active.some((period) => period.period_start <= day && period.period_end >= day);
                const pending = stats.get(s.id)?.pending ?? 0;
                return <tr key={s.id}>
                  <td>{day}</td><td>{s.title} <ActivityBadge type={s.activity_type} /></td><td>{stats.get(s.id)?.marked ?? 0}</td>
                  <td>{s.session_signoffs ? <><Pill tone="ok" icon="check">{s.session_signoffs.profiles?.full_name ?? 'Signed'}</Pill>
                    <div className="muted">{fmtDateTime(s.session_signoffs.signed_at)}</div></>
                    : locked ? <Pill tone="locked" icon="lock">Previously locked</Pill>
                    : pending ? <Pill tone="warn">{pending} to review</Pill>
                    : new Date(s.ends_at).getTime() > now ? <Pill>Scheduled or running</Pill>
                    : <Pill tone="warn">Awaiting sign-off</Pill>}</td>
                  <td><Link to={`/sessions/${s.id}`} state={{ verificationUrl: pathname + search }}>Open roster</Link></td>
                </tr>;
              })}</tbody>
            </table></div>
          )}
          {!facilitator && sessions.length > 0 && <div className="card stack" style={{ marginTop: 12 }}>
            {data.signoff ? <p><Pill tone="locked" icon="lock">Signed off</Pill> {data.signoff.profiles?.full_name} · {fmtDateTime(data.signoff.signed_at)}</p>
              : overlap ? <p>Part of this range is already locked. Select an unsigned period to sign off.</p>
              : open ? <p>Wait for all scheduled sessions in this period to finish.</p>
              : waiting > 0 ? <p>{waiting} session(s) still need a facilitator signature.</p>
              : <>
                <Field label="Manager note (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <div><button className="btn primary" disabled={act.busy || loading} onClick={signoff}>Sign off period</button></div>
              </>}
          </div>}
          {!facilitator && <><h2>Sign-off history</h2>
            {data.signoffs.length === 0 ? <p className="muted">No sign-offs for this cohort yet.</p> :
              <div className="tablewrap"><table><thead><tr><th>Period</th><th>Signed by</th><th>When</th><th>Status</th></tr></thead>
                <tbody>{data.signoffs.map((s) => <tr key={s.id}>
                  <td>{s.period_start} to {s.period_end}</td><td>{s.profiles?.full_name ?? '—'}</td><td>{fmtDateTime(s.signed_at)}</td>
                  <td>{s.revoked_at ? <span>Reopened · {s.revoke_reason}</span> : <Pill tone="locked" icon="lock">Active</Pill>}
                    {!s.revoked_at && profile?.role === 'admin' && (reopenId === s.id ?
                      <form className="stack" onSubmit={(e) => {
                        e.preventDefault();
                        act.run(async () => {
                          await rpc('revoke_signoff', { p_id: s.id, p_reason: reason.trim() });
                          setReopenId(null); reload();
                        }, 'Period reopened. The reason was saved.');
                      }}>
                        <Field label="Reason for reopening"><input required minLength={10} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                        <div className="row"><button className="btn danger" disabled={act.busy || reason.trim().length < 10}>Reopen period</button>
                          <button type="button" className="btn" onClick={() => setReopenId(null)}>Cancel</button></div>
                      </form>
                      : <button className="btn" onClick={() => { setReason(''); setReopenId(s.id); }}>Reopen</button>)}
                  </td>
                </tr>)}</tbody></table></div>}
          </>}
        </>}
    </Page>
  );
}
