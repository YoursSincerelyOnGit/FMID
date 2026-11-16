import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import type { Cohort } from '../../lib/models';
import { Empty, ErrorBanner, Field, Loading, OkBanner, Page } from '../../components/ui';

type Fac = { id: string; full_name: string | null };
type Link = { cohort_id: string; facilitator_id: string };

export default function AdminCohorts() {
  const { data, error, loading, reload } = useLoad(async () => {
    const [cohorts, facs, links, learners] = await Promise.all([
      query<Cohort[]>(supabase.from('cohorts').select('*').order('name')),
      query<Fac[]>(supabase.from('profiles').select('id, full_name').eq('role', 'facilitator').eq('is_active', true).order('full_name')),
      query<Link[]>(supabase.from('cohort_facilitators').select('cohort_id, facilitator_id')),
      query<{ cohort_id: string | null }[]>(supabase.from('profiles').select('cohort_id').eq('role', 'learner').eq('is_active', true)),
    ]);
    return { cohorts, facs, links, learners };
  }, []);
  const act = useAction();
  const [f, setF] = useState({ name: '', starts_on: '', ends_on: '' });
  const create = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    await write(supabase.from('cohorts').insert({ name: f.name, starts_on: f.starts_on || null, ends_on: f.ends_on || null })); setF({ name: '', starts_on: '', ends_on: '' }); reload();
  }, 'Cohort created.'); };
  const toggle = (c: string, fac: string, on: boolean) => act.run(async () => {
    await write(on ? supabase.from('cohort_facilitators').delete().eq('cohort_id', c).eq('facilitator_id', fac) : supabase.from('cohort_facilitators').insert({ cohort_id: c, facilitator_id: fac })); reload();
  });
  if (loading && !data) return <Loading />;
  return (
    <Page title="Cohorts" sub="Group learners, and decide which facilitators run each cohort. Assign learners on the Users page.">
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <form onSubmit={create} className="card stack"><h3>New cohort</h3>
        <div className="grid3">
          <Field label="Name"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="FMID Cyber Security 2026" /></Field>
          <Field label="Starts"><input type="date" value={f.starts_on} onChange={(e) => setF({ ...f, starts_on: e.target.value })} /></Field>
          <Field label="Ends"><input type="date" min={f.starts_on} value={f.ends_on} onChange={(e) => setF({ ...f, ends_on: e.target.value })} /></Field>
        </div><div><button className="btn primary" disabled={act.busy}>Create</button></div></form>
      {!data?.cohorts.length ? <Empty>No cohorts yet.</Empty> : data.cohorts.map((c) => (
        <div key={c.id} className="card"><div className="row between"><h3>{c.name}</h3><span className="muted">{data.learners.filter((l) => l.cohort_id === c.id).length} active learner(s) · {c.starts_on ?? '?'} → {c.ends_on ?? '?'}</span></div>
          <div className="muted">Facilitators:</div>
          <div className="row">{data.facs.length === 0 ? <span className="muted">No facilitator accounts yet.</span> : data.facs.map((fac) => { const on = data.links.some((l) => l.cohort_id === c.id && l.facilitator_id === fac.id);
            return <label key={fac.id} className="row"><input type="checkbox" checked={on} onChange={() => toggle(c.id, fac.id, on)} /> {fac.full_name}</label>; })}</div></div>))}
    </Page>
  );
}
