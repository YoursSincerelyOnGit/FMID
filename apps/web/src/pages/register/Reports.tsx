import { useState } from 'react';
import { useLoad } from '../../lib/useLoad';
import { loadBalances, loadCohorts, loadRegister, validPeriod } from '../../lib/registerData';
import { auditTimestamp, downloadBlob, downloadText, registerCsv, signatureStatus } from '../../lib/register';
import { registerWorkbook } from '../../lib/exportXlsx';
import { monthRange, saToday } from '../../lib/time';
import { RegisterGrid } from '../../components/RegisterGrid';
import { ActivityBadge, CohortSelect, Empty, ErrorBanner, Field, Loading, Page, Pill } from '../../components/ui';

export default function Reports() {
  const today = saToday();
  const [cohort, setCohort] = useState(''); const [from, setFrom] = useState(() => monthRange(today).first); const [to, setTo] = useState(today);
  const valid = validPeriod(from, to);
  const cohorts = useLoad(loadCohorts, []);
  const { data: result, error, loading, reload } = useLoad(async () => {
    if (!cohort || !valid) return null;
    const base = await loadRegister(cohort, from, to);
    const balances = await loadBalances(base.reg.learners.map((l) => l.id));
    return { ...base, balances };
  }, [cohort, from, to, valid]);
  const data = !loading && !error && result?.cohort === cohort && result.from === from && result.to === to ? result : null;
  const cohortName = cohorts.data?.find((c) => c.id === cohort)?.name ?? '';
  const meta = data && { ...data, cohort: cohortName };
  const filename = `Forvis-Mazars-register-${cohortName}-${from}-${to}${data?.signoff ? '' : '-DRAFT'}`;
  const printDates = data ? Array.from({ length: Math.ceil(data.reg.dates.length / 14) },
    (_, index) => data.reg.dates.slice(index * 14, (index + 1) * 14)) : [];

  return (
    <Page title="Reports & Export" sub="Download a cohort register with attendance, facilitator verification and manager sign-off."
      actions={data && meta && cohortName && data.sessions.length > 0 && <>
        <button className="btn primary" onClick={() => downloadBlob(`${filename}.xlsx`, registerWorkbook({ ...data, meta }))}>Download Excel</button>
        <button className="btn" onClick={() => downloadText(`${filename}.csv`, registerCsv(data.reg, meta))}>Download CSV</button>
        <button className="btn" onClick={() => window.print()}>Print / Save as PDF</button></>}>
      <div className="card grid3 noprint">
        <Field label="Cohort"><CohortSelect cohorts={cohorts.data ?? []} value={cohort} onChange={setCohort} /></Field>
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBanner msg={error ?? cohorts.error} />
      {error && <button className="btn noprint" onClick={reload}>Retry</button>}
      {!cohort ? <Empty>Choose a cohort and a period.</Empty> : !valid ? <Empty>Choose a valid date range.</Empty> :
        loading ? <Loading /> : data && (data.sessions.length === 0 ? <Empty icon="calendar">No sessions in this period.</Empty> :
        <div className={`register-report watermark ${data.signoff ? '' : 'draft'}`}>
          <div className="printonly printlogo"><img src="/brand/forvis-mazars-logo.png" alt="Forvis Mazars" /></div>
          <h2 style={{ marginTop: 0 }}>{cohortName} attendance register</h2>
          <p>{from} to {to} · {data.signoff ? <Pill tone="locked" icon="lock">Signed off</Pill> : <Pill tone="warn">DRAFT</Pill>}</p>
          {data.signoff ? <p>Manager sign-off by <strong>{data.signoff.profiles?.full_name ?? '—'}</strong> on {auditTimestamp(data.signoff.signed_at)}.
            Signed period {data.signoff.period_start} to {data.signoff.period_end}.</p>
            : <p className="muted">Choose a range within a single manager-signed period to export a signed register.</p>}
          <div className="noprint"><RegisterGrid reg={data.reg} /></div>
          {printDates.map((dates) => <section key={dates[0]} className="printonly report-register-section">
            {printDates.length > 1 && <h3>{dates[0]} to {dates.at(-1)}{data.signoff ? '' : ' · DRAFT'}</h3>}
            <RegisterGrid reg={data.reg} dates={dates} />
          </section>)}
          <h2>Facilitator verification</h2>
          <div className="tablewrap"><table><thead><tr><th>Session start (SAST)</th><th>Session</th><th>Status</th><th>Signed by</th><th>Signed at (SAST)</th></tr></thead>
            <tbody>{data.sessions.map((s) => <tr key={s.id}><td>{auditTimestamp(s.starts_at)}</td>
              <td>{s.title} <ActivityBadge type={s.activity_type} /></td><td>{signatureStatus(s, data.signoff)}</td>
              <td>{s.session_signoffs?.profiles?.full_name ?? '—'}</td><td>{s.session_signoffs ? auditTimestamp(s.session_signoffs.signed_at) : '—'}</td>
            </tr>)}</tbody></table></div>
          {data.signoff && data.sessions.some((s) => !s.session_signoffs) &&
            <p className="muted">Legacy period locks predate named facilitator roster sign-off.</p>}
          <h2>Leave</h2>
          {data.leave.length === 0 ? <p className="muted">No approved leave in this period.</p> : (
            <div className="tablewrap"><table><thead><tr><th>Learner</th><th>Type</th><th>From</th><th>To</th><th>Request working days</th></tr></thead>
              <tbody>{data.leave.map((l) => <tr key={l.id}><td>{l.full_name}</td><td>{l.leave_type}{l.category === 'extended' ? ' (extended)' : ''}</td><td>{l.starts_on}</td><td>{l.ends_on}</td><td>{l.working_days}</td></tr>)}</tbody></table></div>)}
          <h3 style={{ marginTop: 16 }}>Current leave balances ({today.slice(0, 4)})</h3>
          <div className="tablewrap"><table><thead><tr><th>Learner</th><th>Type</th><th>Entitlement</th><th>Taken</th><th>Remaining</th></tr></thead>
            <tbody>{data.balances.filter((b) => b.counts_against_balance).map((b) => <tr key={b.learner_id + b.leave_type_id}><td>{b.full_name}</td><td>{b.name}</td><td>{b.annual_days}</td><td>{b.taken_days}</td><td>{b.remaining_days}</td></tr>)}</tbody></table></div>
        </div>)}
    </Page>
  );
}
