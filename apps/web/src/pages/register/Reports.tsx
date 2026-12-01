import { useState } from 'react';
import { useLoad } from '../../lib/useLoad';
import { loadBalances, loadCohorts, loadRegister } from '../../lib/registerData';
import { downloadBlob, downloadText, registerCsv } from '../../lib/register';
import { registerWorkbook } from '../../lib/exportXlsx';
import { monthRange, saToday } from '../../lib/time';
import { supabase } from '../../lib/supabase';
import { query } from '../../lib/api/rpc';
import { RegisterGrid } from '../../components/RegisterGrid';
import { CohortSelect, Empty, ErrorBanner, Field, Loading, Page } from '../../components/ui';

export default function Reports() {
  const m = monthRange(saToday());
  const [cohort, setCohort] = useState(''); const [from, setFrom] = useState(m.first); const [to, setTo] = useState(m.last);
  const cohorts = useLoad(loadCohorts, []);
  const { data, error, loading } = useLoad(async () => {
    if (!cohort) return null;
    const base = await loadRegister(cohort, from, to);
    const [balances, facilitators] = await Promise.all([
      loadBalances(base.reg.learners.map((l) => l.id)),
      query<{ profiles: { full_name: string | null } | { full_name: string | null }[] | null }[]>(supabase.from('cohort_facilitators').select('profiles(full_name)').eq('cohort_id', cohort)),
    ]);
    const facNames = facilitators.flatMap((f) => (Array.isArray(f.profiles) ? f.profiles : f.profiles ? [f.profiles] : [])).map((p) => p.full_name).filter(Boolean) as string[];
    return { ...base, balances, facNames };
  }, [cohort, from, to]);
  const cohortName = cohorts.data?.find((c) => c.id === cohort)?.name ?? '';
  const signed = !!data?.signoff;

  return (
    <Page title="Reports & Export" sub="Download or print the register for a period. Unsigned periods are marked DRAFT."
      actions={data && <>
        <button className="btn" onClick={() => downloadBlob(`Forvis-Mazars-register-${cohortName}-${from}-${to}${signed ? '' : '-DRAFT'}.xlsx`, registerWorkbook({ reg: data.reg, rows: data.rows, leave: data.leave, balances: data.balances,
          meta: { cohort: cohortName, from, to, signed, signedAt: data.signoff?.signed_at.slice(0, 10), managerName: data.signoff?.profiles?.full_name, facilitators: data.facNames } }))}>Download Excel (.xlsx)</button>
        <button className="btn" onClick={() => downloadText(`Forvis-Mazars-register-${cohortName}-${from}-${to}${signed ? '' : '-DRAFT'}.csv`, registerCsv(data.reg, { cohort: cohortName, from, to, signed }))}>Download CSV</button>
        <button className="btn primary" onClick={() => window.print()}>Print / Save as PDF</button></>}>
      <div className="card grid3 noprint">
        <Field label="Cohort"><CohortSelect cohorts={cohorts.data ?? []} value={cohort} onChange={setCohort} /></Field>
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBanner msg={error ?? cohorts.error} />
      {!cohort ? <Empty>Choose a cohort and a period.</Empty> : loading && !data ? <Loading /> : data && (
        <div className={`watermark ${signed ? '' : 'draft'}`}>
          <div className="printonly printlogo"><img src="/brand/forvis-mazars-logo.png" alt="Forvis Mazars" /></div>
          <h2 style={{ marginTop: 0 }}>Attendance register — {cohortName}</h2>
          <p>Period: {from} to {to} · {signed ? `Signed off ${data.signoff!.signed_at.slice(0, 10)}` : 'DRAFT — this period is not signed off'}</p>
          <RegisterGrid reg={data.reg} />
          <h2>Leave</h2>
          {data.leave.length === 0 ? <p className="muted">No approved leave in this period.</p> : (
            <div className="tablewrap"><table><thead><tr><th>Learner</th><th>Type</th><th>From</th><th>To</th><th>Working days</th></tr></thead>
              <tbody>{data.leave.map((l) => <tr key={l.id}><td>{l.full_name}</td><td>{l.leave_type}{l.category === 'extended' ? ' (extended)' : ''}</td><td>{l.starts_on}</td><td>{l.ends_on}</td><td>{l.working_days}</td></tr>)}</tbody></table></div>)}
          <h3 style={{ marginTop: 16 }}>Leave balances ({new Date().getFullYear()})</h3>
          <div className="tablewrap"><table><thead><tr><th>Learner</th><th>Type</th><th>Entitlement</th><th>Taken</th><th>Remaining</th></tr></thead>
            <tbody>{data.balances.filter((b) => b.category === 'ordinary').map((b) => <tr key={b.learner_id + b.leave_type_id}><td>{b.full_name}</td><td>{b.name}</td><td>{b.annual_days}</td><td>{b.taken_days}</td><td>{b.remaining_days}</td></tr>)}</tbody></table></div>
          <div className="grid2" style={{ marginTop: 40 }}>
            <div><div style={{ borderTop: '1px solid var(--space)', paddingTop: 4 }}>Facilitator: {data.facNames.join(', ') || '—'}<br />Signature / date</div></div>
            <div><div style={{ borderTop: '1px solid var(--space)', paddingTop: 4 }}>Manager: {data.signoff?.profiles?.full_name ?? '—'}{data.signoff ? ` (${data.signoff.signed_at.slice(0, 10)})` : ''}<br />Signature / date</div></div>
          </div>
        </div>)}
    </Page>
  );
}
