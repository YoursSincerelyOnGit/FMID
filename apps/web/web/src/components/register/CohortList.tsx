import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLoad } from '../../lib/useLoad';
import { loadCohortOverview, type CohortOverview, type SignState } from '../../lib/cohortOverview';
import { between, pct, rate } from '../../lib/metrics';
import { monthRange, saToday } from '../../lib/time';
import { Empty, ErrorBanner, Loading, Pill } from '../ui';

type Filter = 'all' | 'approval' | 'ready' | 'signed';
const FILTERS: [Filter, string][] = [['all', 'All'], ['approval', 'Needs approval'], ['ready', 'Ready to sign off'], ['signed', 'Signed off']];
const matches = (o: CohortOverview, f: Filter) => f === 'all' || (f === 'approval' && o.pending.length > 0) || (f === 'ready' && o.sign === 'ready') || (f === 'signed' && o.sign === 'signed');

export const SignChip = ({ sign }: { sign: SignState }) =>
  sign === 'signed' ? <Pill tone="locked" icon="lock">Signed off</Pill>
  : sign === 'ready' ? <Pill tone="ok" icon="check">Ready to sign off</Pill>
  : sign === 'needs_approval' ? <Pill tone="warn" icon="alert">Not ready: approvals open</Pill>
  : <Pill>No finished sessions</Pill>;

/** Step 1 of the Register: pick a cohort from a searchable list (no dropdown). */
export function CohortList() {
  const nav = useNavigate();
  const today = saToday(); const month = monthRange(today);
  const { data, error, loading } = useLoad(() => loadCohortOverview(month.first, today, month.first), [today]);
  const [params] = useSearchParams();
  const initial = params.get('filter') as Filter | null;   // dashboard tiles link here with a filter already applied
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState<Filter>(initial && FILTERS.some(([v]) => v === initial) ? initial : 'all');
  const shown = useMemo(() => (data?.list ?? []).filter((o) => matches(o, filter) && o.cohort.name.toLowerCase().includes(search.trim().toLowerCase())), [data, filter, search]);
  if (loading && !data) return <Loading />;
  return (
    <>
      <ErrorBanner msg={error} />
      <div className="row between noprint" style={{ marginBottom: 12 }}>
        <div className="chipbar" role="group" aria-label="Filter cohorts" style={{ margin: 0 }}>
          {FILTERS.map(([v, l]) => <button key={v} type="button" className={`chip${filter === v ? ' on' : ''}`} onClick={() => setFilter(v)}>{l} ({(data?.list ?? []).filter((o) => matches(o, v)).length})</button>)}
        </div>
        <input type="search" placeholder="Search cohorts…" aria-label="Search cohorts" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {shown.length === 0 ? <Empty icon="folder">{data?.list.length ? 'No cohorts match.' : 'No cohorts yet.'}</Empty> : shown.map((o) => (
        <button key={o.cohort.id} type="button" className="card cohortcard" onClick={() => nav(`/register/${o.cohort.id}`)}>
          <div className="row between">
            <div><h3 style={{ margin: 0 }}>{o.cohort.name}</h3>
              <div className="muted">{o.learners} learner(s) · {o.cohort.starts_on ?? '?'} → {o.cohort.ends_on ?? '?'}</div></div>
            <div className="row" style={{ gap: 8 }}>
              <span title="Attendance this month"><b style={{ fontSize: 20 }}>{pct(rate(between(o.rows, month.first, today), today))}</b> <span className="muted">this month</span></span>
              {o.pending.length > 0 && <Pill tone="warn" icon="alert">{o.pending.length} awaiting approval</Pill>}
              <SignChip sign={o.sign} />
            </div>
          </div>
        </button>))}
    </>
  );
}
