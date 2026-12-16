import { useMemo, useState } from 'react';
import { useLoad } from '../../lib/useLoad';
import { buildRegisterExcel, loadRegister } from '../../lib/registerData';
import { downloadBlob, downloadText, registerCsv, type Register } from '../../lib/register';
import { RegisterGrid } from '../RegisterGrid';
import { Empty, ErrorBanner, Loading, Pill } from '../ui';

type StatusFilter = 'all' | 'absent' | 'late' | 'leave' | 'unverified';
const STATUS_OPTIONS: [StatusFilter, string][] = [['all', 'All learners'], ['absent', 'With absences'], ['late', 'With late arrivals'], ['leave', 'On leave'], ['unverified', 'Records not verified']];

/** The register grid for one cohort and period, with search, a status filter and CSV / Excel download. Shared by managers, admins, DEDAT and facilitators. */
export function RegisterPanel({ cohortId, cohortName, from, to, linkLearners }: { cohortId: string; cohortName: string; from: string; to: string; linkLearners: boolean }) {
  const { data, error, loading } = useLoad(() => loadRegister(cohortId, from, to), [cohortId, from, to]);
  const [search, setSearch] = useState(''); const [status, setStatus] = useState<StatusFilter>('all');
  const [busy, setBusy] = useState(false); const [dlError, setDlError] = useState<string | null>(null);

  const reg: Register | null = useMemo(() => {
    if (!data) return null;
    const q = search.trim().toLowerCase();
    const keep = data.reg.learners.filter((l) => {
      if (q && !l.name.toLowerCase().includes(q)) return false;
      const cells = Object.values(l.cells).flat();
      if (status === 'absent') return l.absent > 0;
      if (status === 'late') return cells.some((c) => c.code === 'LT');
      if (status === 'leave') return l.leave > 0;
      if (status === 'unverified') return cells.some((c) => !c.verified && c.code !== '·');
      return true;
    });
    return { ...data.reg, learners: keep };
  }, [data, search, status]);

  const excel = async () => { setBusy(true); setDlError(null);
    try { const { blob, filename } = await buildRegisterExcel(cohortId, cohortName, from, to); downloadBlob(filename, blob); }
    catch (e) { setDlError(e instanceof Error ? e.message : 'Could not build the Excel file.'); } finally { setBusy(false); } };

  return (
    <>
      <div className="row between noprint" style={{ marginBottom: 12 }}>
        <div className="row">
          <input type="search" placeholder="Search learners…" aria-label="Search learners" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Filter learners" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>{STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </div>
        {data && <div className="row">
          <button className="btn" disabled={busy} onClick={excel}>{busy ? 'Preparing…' : 'Download Excel'}</button>
          <button className="btn" onClick={() => downloadText(`register-${cohortName}-${from}-${to}.csv`, registerCsv(data.reg, { cohort: cohortName, from, to, signed: !!data.signoff }))}>Download CSV</button>
        </div>}
      </div>
      <ErrorBanner msg={error ?? dlError} />
      {loading && !data ? <Loading /> : data && reg && (<>
        <p>{data.signoff ? <Pill tone="locked" icon="lock">Signed off by {data.signoff.profiles?.full_name}</Pill> : <Pill tone="warn" icon="alert">Not signed off</Pill>}
          {data.reg.unverified > 0 && <> <Pill tone="warn">{data.reg.unverified} record(s) not verified</Pill></>}</p>
        {reg.learners.length === 0 && data.reg.learners.length > 0 ? <Empty icon="search">No learners match these filters.</Empty> : <RegisterGrid reg={reg} linkLearners={linkLearners} />}
      </>)}
    </>
  );
}
