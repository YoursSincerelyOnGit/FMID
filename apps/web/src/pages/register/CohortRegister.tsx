import { useState } from 'react';
import { useLoad } from '../../lib/useLoad';
import { loadCohorts, loadRegister } from '../../lib/registerData';
import { downloadText, registerCsv } from '../../lib/register';
import { monthRange, saToday } from '../../lib/time';
import { useAuth } from '../../contexts/AuthContext';
import { RegisterGrid } from '../../components/RegisterGrid';
import { CohortSelect, Empty, ErrorBanner, Field, Loading, Page, Pill } from '../../components/ui';

export default function CohortRegister() {
  const { profile } = useAuth();
  const m = monthRange(saToday());
  const [cohort, setCohort] = useState(''); const [from, setFrom] = useState(m.first); const [to, setTo] = useState(m.last);
  const cohorts = useLoad(loadCohorts, []);
  const { data, error, loading } = useLoad(() => (cohort ? loadRegister(cohort, from, to) : Promise.resolve(null)), [cohort, from, to]);
  const name = cohorts.data?.find((c) => c.id === cohort)?.name ?? '';
  return (
    <Page title="Cohort Register" sub="Learners down, days across. Same data DEDAT receives."
      actions={data && <button className="btn" onClick={() => downloadText(`register-${name}-${from}-${to}.csv`, registerCsv(data.reg, { cohort: name, from, to, signed: !!data.signoff }))}>Download CSV</button>}>
      <div className="card grid3">
        <Field label="Cohort"><CohortSelect cohorts={cohorts.data ?? []} value={cohort} onChange={setCohort} /></Field>
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBanner msg={error ?? cohorts.error} />
      {!cohort ? <Empty>Pick a cohort.</Empty> : loading && !data ? <Loading /> : data && (<>
        <p>{data.signoff ? <Pill bg="#dcfce7" color="#166534">🔒 Signed off by {data.signoff.profiles?.full_name}</Pill> : <Pill bg="#fef3c7" color="#92400e">Not signed off</Pill>}
          {data.reg.unverified > 0 && <> <Pill bg="#fef3c7" color="#92400e">{data.reg.unverified} record(s) not verified</Pill></>}</p>
        <RegisterGrid reg={data.reg} linkLearners={profile?.role !== 'facilitator'} />
      </>)}
    </Page>
  );
}
