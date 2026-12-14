import { useState } from 'react';
import { useLoad } from '../../lib/useLoad';
import { loadCohorts, loadRegister, validPeriod } from '../../lib/registerData';
import { downloadText, registerCsv } from '../../lib/register';
import { fmtDay, fmtTime, monthRange, saToday } from '../../lib/time';
import { useAuth } from '../../contexts/AuthContext';
import { RegisterGrid } from '../../components/RegisterGrid';
import { CohortSelect, Empty, ErrorBanner, Field, Loading, Page, Pill } from '../../components/ui';
import { ACTIVITY, METHOD_LABEL, STATUS_LABEL } from '../../lib/models';

export default function CohortRegister() {
  const { profile } = useAuth();
  const m = monthRange(saToday());
  const [cohort, setCohort] = useState(''); const [from, setFrom] = useState(m.first); const [to, setTo] = useState(m.last);
  const [view, setView] = useState<'dates' | 'grid'>('dates');
  const [learner, setLearner] = useState('');
  const cohorts = useLoad(loadCohorts, []);
  const valid = validPeriod(from, to);
  const { data: result, error, loading } = useLoad(() => (cohort && valid ? loadRegister(cohort, from, to) : Promise.resolve(null)), [cohort, from, to, valid]);
  const data = !loading && !error && result?.cohort === cohort && result.from === from && result.to === to ? result : null;
  const name = cohorts.data?.find((c) => c.id === cohort)?.name ?? '';
  const selectedLearner = data?.reg.learners.some((l) => l.id === learner) ? learner : '';
  const dates = new Map<string, NonNullable<typeof data>['rows']>();
  for (const row of data?.rows ?? []) {
    if (selectedLearner && row.learner_id !== selectedLearner) continue;
    const rows = dates.get(row.session_date) ?? [];
    rows.push(row);
    dates.set(row.session_date, rows);
  }
  return (
    <Page title="Cohort register" sub="Venue and host-site check-ins use GPS. Off-site claims are reviewed by the facilitator."
      actions={data && data.sessions.length > 0 && <button className="btn" onClick={() =>
        downloadText(`register-${name}-${from}-${to}${data.signoff ? '' : '-DRAFT'}.csv`, registerCsv(data.reg, { ...data, cohort: name }))}>Download CSV</button>}>
      <div className="card grid3">
        <Field label="Cohort"><CohortSelect cohorts={cohorts.data ?? []} value={cohort} onChange={(value) => { setCohort(value); setLearner(''); }} /></Field>
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBanner msg={error ?? cohorts.error} />
      {!cohort ? <Empty>Pick a cohort.</Empty> : !valid ? <Empty>Choose a valid date range.</Empty> : loading ? <Loading /> : data && (<>
        <p>{data.signoff ? <Pill tone="locked" icon="lock">Signed off by {data.signoff.profiles?.full_name}</Pill> : <Pill tone="warn" icon="alert">Not signed off</Pill>}
          {data.reg.unverified > 0 && <> <Pill tone="warn">{data.reg.unverified} record(s) not verified</Pill></>}</p>
        <div className="row register-view">
          <button className="btn" aria-pressed={view === 'dates'} onClick={() => setView('dates')}>By date</button>
          <button className="btn" aria-pressed={view === 'grid'} onClick={() => setView('grid')}>Register grid</button>
          {view === 'dates' && <Field label="Learner"><select value={selectedLearner} onChange={(e) => setLearner(e.target.value)}>
            <option value="">All learners</option>{data.reg.learners.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select></Field>}
        </div>
        {view === 'grid' ? <RegisterGrid reg={data.reg} linkLearners={profile?.role !== 'facilitator'} /> :
          dates.size ? <div className="stack">{[...dates].sort(([a], [b]) => a.localeCompare(b)).map(([day, rows], index) => (
            <details key={day} open={index === 0} className="card register-day">
              <summary>{fmtDay(day)} <time className="muted" dateTime={day}>{day}</time></summary>
              <div className="tablewrap"><table>
                <thead><tr><th>Learner</th><th>Session</th><th>Status</th><th>How recorded</th></tr></thead>
                <tbody>{rows.map((row) => <tr key={`${row.session_id}-${row.learner_id}`}>
                  <td>{row.full_name ?? 'Unknown'}</td>
                  <td>{row.title}<div className="muted">{fmtTime(row.starts_at)} · {ACTIVITY[row.activity_type]?.label}</div></td>
                  <td>{row.status ? STATUS_LABEL[row.status] : 'Unmarked'}</td>
                  <td>{row.verification_method_used ? METHOD_LABEL[row.verification_method_used] : '—'}</td>
                </tr>)}</tbody>
              </table></div>
            </details>
          ))}</div> : <Empty icon="clipboard">No attendance records for the selected dates.</Empty>}
      </>)}
    </Page>
  );
}
