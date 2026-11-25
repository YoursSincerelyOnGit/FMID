import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import { ErrorBanner, Field, Loading, OkBanner, Page, Pill } from '../../components/ui';
import { LeaveBalancesSection } from '../../components/LeaveBalancesSection';

type LT = { id: string; name: string; code: string; category: 'ordinary' | 'extended'; annual_days: number; accrual_days_worked: number | null; counts_against_balance: boolean; requires_attachment: boolean; is_active: boolean;
  manager_only?: boolean; only_after_type_id?: string | null };
type Hol = { holiday_on: string; name: string };
const blank = { name: '', code: 'L', category: 'ordinary' as LT['category'], annual_days: 0, accrual_days_worked: null as number | null, counts_against_balance: true, requires_attachment: false };
/** '' (or 0) = fixed amount per year; otherwise 1 day of leave per this many days worked */
const toAccrual = (v: string) => (v.trim() === '' || Number(v) <= 0 ? null : Number(v));

export default function AdminLeaveSettings() {
  const { data, error, loading, reload } = useLoad(async () => {
    const [types, hols] = await Promise.all([
      query<LT[]>(supabase.from('leave_types').select('*').order('name')),
      query<Hol[]>(supabase.from('public_holidays').select('*').order('holiday_on')),
    ]);
    return { types, hols };
  }, []);
  const act = useAction();
  const [t, setT] = useState(blank); const [h, setH] = useState({ date: '', name: '' });
  const addType = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => { await write(supabase.from('leave_types').insert(t)); setT(blank); reload(); }, 'Leave type added.'); };
  const addHol = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => { await write(supabase.from('public_holidays').insert({ holiday_on: h.date, name: h.name })); setH({ date: '', name: '' }); reload(); }); };
  const upd = (id: string, p: Partial<LT>) => act.run(async () => { await write(supabase.from('leave_types').update(p).eq('id', id)); reload(); });
  if (loading && !data) return <Loading />;
  return (
    <Page title="Leave Settings" sub="Leave types and entitlements come from the learnership agreement. A type can build up from days worked (1 day per N days a learner is present or late; no yearly reset; what is left expires 6 months after the cohort ends) or be a fixed number of days per calendar year. Public holidays are excluded from working-day counts.">
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <form onSubmit={addType} className="card stack"><h3>Add leave type</h3>
        <div className="grid3">
          <Field label="Name"><input required value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field>
          <Field label="Register code (e.g. SL, ML)"><input required maxLength={4} value={t.code} onChange={(e) => setT({ ...t, code: e.target.value.toUpperCase() })} /></Field>
          <Field label="Category"><select value={t.category} onChange={(e) => setT({ ...t, category: e.target.value as LT['category'] })}><option value="ordinary">Ordinary (has a balance)</option><option value="extended">Extended (maternity etc.)</option></select></Field>
          <Field label="Builds up: 1 day per N days worked (blank = fixed per year)"><input type="number" min={1} step={0.5} placeholder="e.g. 17" value={t.accrual_days_worked ?? ''} onChange={(e) => setT({ ...t, accrual_days_worked: toAccrual(e.target.value) })} /></Field>
          {t.accrual_days_worked == null && <Field label="Days per year"><input type="number" min={0} step={0.5} value={t.annual_days} onChange={(e) => setT({ ...t, annual_days: Number(e.target.value) })} /></Field>}
        </div>
        <div className="row">
          <label className="row"><input type="checkbox" checked={t.counts_against_balance} onChange={(e) => setT({ ...t, counts_against_balance: e.target.checked })} /> Counts against balance</label>
          <label className="row"><input type="checkbox" checked={t.requires_attachment} onChange={(e) => setT({ ...t, requires_attachment: e.target.checked })} /> Requires document</label>
        </div><div><button className="btn primary" disabled={act.busy}>Add</button></div></form>
      <div className="tablewrap"><table><thead><tr><th>Name</th><th>Code</th><th>Category</th><th>1 day per N days worked</th><th>Days / year (fixed)</th><th>Document</th><th>Active</th></tr></thead>
        <tbody>{data?.types.map((x) => x.manager_only ? (
          // Manager-only types (Unpaid Leave) are shown here but set up by the system: nothing on this row can be changed
          <tr key={x.id}><td>{x.name} <Pill bg="#fef3c7" color="#92400e">Managers only</Pill></td><td>{x.code}</td><td>{x.category}</td>
            <td colSpan={4} className="muted">Recorded by a manager on Leave Approvals; learners cannot request it. Days show as <b>Absent</b> in attendance.
              {x.only_after_type_id && <> Only once the learner's <b>{data.types.find((o) => o.id === x.only_after_type_id)?.name ?? 'linked leave'}</b> is used up.</>} No balance. {x.is_active ? '' : '(inactive)'}</td></tr>
        ) : <tr key={x.id}><td>{x.name}</td><td>{x.code}</td><td>{x.category}</td>
          <td><input type="number" min={1} step={0.5} style={{ width: 90 }} placeholder="fixed" defaultValue={x.accrual_days_worked ?? ''} onBlur={(e) => toAccrual(e.target.value) !== x.accrual_days_worked && upd(x.id, { accrual_days_worked: toAccrual(e.target.value) })} /></td>
          <td><input disabled={x.accrual_days_worked != null} type="number" min={0} step={0.5} style={{ width: 90 }} defaultValue={x.annual_days} onBlur={(e) => Number(e.target.value) !== x.annual_days && upd(x.id, { annual_days: Number(e.target.value) })} /></td>
          <td><input type="checkbox" checked={x.requires_attachment} onChange={(e) => upd(x.id, { requires_attachment: e.target.checked })} /></td>
          <td><input type="checkbox" checked={x.is_active} onChange={(e) => upd(x.id, { is_active: e.target.checked })} /></td></tr>)}</tbody></table></div>
      <h2>Public holidays</h2>
      <form onSubmit={addHol} className="card row"><input type="date" required value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} style={{ maxWidth: 180 }} />
        <input required placeholder="Name" value={h.name} onChange={(e) => setH({ ...h, name: e.target.value })} style={{ maxWidth: 260 }} /><button className="btn primary" disabled={act.busy}>Add holiday</button></form>
      <div className="tablewrap"><table><tbody>{data?.hols.map((x) => <tr key={x.holiday_on}><td>{x.holiday_on}</td><td>{x.name}</td>
        <td><button className="btn danger" onClick={() => act.run(async () => { await write(supabase.from('public_holidays').delete().eq('holiday_on', x.holiday_on)); reload(); })}>Remove</button></td></tr>)}</tbody></table></div>
      <LeaveBalancesSection />
    </Page>
  );
}
