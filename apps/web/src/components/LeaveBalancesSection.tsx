import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useLoad';
import { query } from '../lib/api/rpc';
import { loadCohorts } from '../lib/registerData';
import { downloadText } from '../lib/register';
import { saToday } from '../lib/time';
import type { LeaveBalance } from '../lib/models';
import { Empty, ErrorBanner, Field, Loading } from './ui';

type Learner = { id: string; full_name: string | null; cohort_id: string | null; is_active: boolean };
type Row = {
  learner: Learner; cohort: string;
  byType: Record<string, LeaveBalance>;
  absent: number; owed: number; expires: string | null; expired: boolean;
};

const RED = '#b42318'; const AMBER = '#92400e';
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const OPEN_KEY = 'fmid.leaveBalances.open';   // remembers open/collapsed per browser (a convenience only)
const readOpen = () => { try { return localStorage.getItem(OPEN_KEY) !== '0'; } catch { return true; } };
const saveOpen = (open: boolean) => { try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch { /* storage unavailable */ } };

/** Current leave balances of every learner: one row per learner, one column per leave type. A collapsible section
 *  (shown on the Leave Settings page). */
export function LeaveBalancesSection() {
  const [open, setOpen] = useState(readOpen);
  const { data, error, loading } = useLoad(async () => {
    const [balances, learners, cohorts] = await Promise.all([
      query<LeaveBalance[]>(supabase.from('leave_balances').select('*')),
      query<Learner[]>(supabase.from('profiles').select('id, full_name, cohort_id, is_active').eq('role', 'learner').order('full_name')),
      loadCohorts(),
    ]);
    return { balances, learners, cohorts };
  }, []);
  const [cohort, setCohort] = useState(''); const [search, setSearch] = useState(''); const [inactive, setInactive] = useState(false);

  // ordinary leave types that have a balance, in a fixed order (Annual Leave first)
  const types = useMemo(() => {
    const seen = new Map<string, LeaveBalance>();
    for (const b of data?.balances ?? []) if (b.category === 'ordinary' && !seen.has(b.leave_type_id)) seen.set(b.leave_type_id, b);
    return [...seen.values()].sort((a, b) => Number(b.code === 'AL') - Number(a.code === 'AL') || a.name.localeCompare(b.name));
  }, [data]);

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.learners
      .filter((l) => (inactive || l.is_active) && (!cohort || l.cohort_id === cohort) && (!q || (l.full_name ?? '').toLowerCase().includes(q)))
      .map((l) => {
        const mine = data.balances.filter((b) => b.learner_id === l.id && b.category === 'ordinary');
        const byType = Object.fromEntries(mine.map((b) => [b.leave_type_id, b]));
        const built = mine.find((b) => b.expires_on);
        return {
          learner: l, cohort: data.cohorts.find((c) => c.id === l.cohort_id)?.name ?? '—', byType,
          absent: mine.reduce((n, b) => n + (b.absent_days ?? 0), 0), owed: mine.reduce((n, b) => n + (b.unpaid_owed_days ?? 0), 0),
          expires: built?.expires_on ?? null, expired: mine.some((b) => b.expired),
        };
      });
  }, [data, cohort, search, inactive]);

  const exportCsv = () => {
    const head = ['Learner', 'Cohort', ...types.flatMap((t) => [`${t.name} left`, `${t.name} earned/allowed`, `${t.name} taken`, `${t.name} pending`]),
      'Absent without reason (unpaid)', 'Unpaid days owed', 'Built-up leave expires'];
    const lines = [head.map(csvCell).join(',')];
    for (const r of rows) {
      lines.push([r.learner.full_name, r.cohort, ...types.flatMap((t): (number | string)[] => { const b = r.byType[t.leave_type_id];
        return b ? [b.remaining_days, b.entitled_days, b.taken_days, b.pending_days] : ['', '', '', '']; }),
        r.absent, r.owed, r.expires ?? ''].map(csvCell).join(','));
    }
    downloadText(`leave-balances-${saToday()}.csv`, lines.join('\r\n'));
  };

  return (
    <details open={open} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setOpen(o); saveOpen(o); }} style={{ marginTop: 24 }}>
      <summary style={{ cursor: 'pointer', listStyle: 'revert' }}>
        <h2 style={{ display: 'inline', margin: 0 }}>Leave balances</h2>
        <span className="muted"> · {open ? 'click to collapse' : `${data ? data.learners.filter((l) => l.is_active).length : '…'} learner(s), click to expand`}</span>
      </summary>
      <p className="muted" style={{ marginTop: 8 }}>How much leave every learner has right now. Annual and sick leave build up from days worked; absences without a valid
        reason are taken off annual leave as unpaid days (never below 0, the rest is owed).</p>
      {loading && !data ? <Loading /> : <>
      <ErrorBanner msg={error} />
      <div className="card row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Field label="Cohort"><select value={cohort} onChange={(e) => setCohort(e.target.value)}>
          <option value="">All cohorts</option>{data?.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Search learner"><input placeholder="Name" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <label className="row"><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Include inactive learners</label>
        <button className="btn" onClick={exportCsv} disabled={!rows.length} style={{ marginLeft: 'auto' }}>Download CSV</button>
      </div>
      {!rows.length ? <Empty>No learners match.</Empty> : (
        <div className="tablewrap"><table>
          <thead><tr><th>Learner</th><th>Cohort</th>
            {types.map((t) => <th key={t.leave_type_id}>{t.name}<div className="muted" style={{ fontWeight: 400 }}>left / {t.accrual_days_worked ? 'earned' : 'per year'}</div></th>)}
            <th>Absent (unpaid)</th><th>Owed</th><th>Expires</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.learner.id}>
              <td><Link to={`/register/learners/${r.learner.id}`}>{r.learner.full_name ?? 'Unknown'}</Link>{!r.learner.is_active && <span className="muted"> (inactive)</span>}</td>
              <td>{r.cohort}</td>
              {types.map((t) => { const b = r.byType[t.leave_type_id]; return (
                <td key={t.leave_type_id}>{b ? <>
                  <b style={b.remaining_days <= 0 ? { color: AMBER } : undefined}>{b.remaining_days}</b><span className="muted"> / {b.entitled_days}</span>
                  {(b.taken_days > 0 || b.pending_days > 0) && <div className="muted">taken {b.taken_days}{b.pending_days ? ` · pending ${b.pending_days}` : ''}</div>}
                </> : '—'}</td>); })}
              <td style={r.absent ? { color: RED } : undefined}>{r.absent || '—'}</td>
              <td style={r.owed ? { color: RED, fontWeight: 700 } : undefined}>{r.owed || '—'}</td>
              <td style={r.expired ? { color: RED } : undefined}>{r.expires ? (r.expired ? `expired ${r.expires}` : r.expires) : '—'}</td>
            </tr>))}</tbody>
        </table></div>)}
      <p className="muted">Left = what the learner can still book (pending requests are shown but not yet taken off). Click a name for the learner's attendance and leave history.</p>
      </>}
    </details>
  );
}
