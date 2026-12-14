import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useAction, useLoad } from '../lib/useLoad';
import { query, write } from '../lib/api/rpc';
import { ErrorBanner, Field, Loading } from './ui';

type Opt = { id: string; name: string };

/** Assign a learner to a host employer for a date range (WIL). Used on the admin page and in a pop-up on the manager dashboard. */
export function PlacementForm({ onSaved }: { onSaved: () => void }) {
  const { data, error, loading } = useLoad(async () => {
    const [learners, sites] = await Promise.all([
      query<{ id: string; full_name: string | null }[]>(supabase.from('profiles').select('id, full_name').eq('role', 'learner').eq('is_active', true).order('full_name')),
      query<Opt[]>(supabase.from('locations').select('id, name').eq('location_type', 'host_employer').eq('is_active', true).order('name')),
    ]);
    return { learners, sites };
  }, []);
  const act = useAction();
  const [f, setF] = useState({ learner: '', site: '', from: '', to: '' });
  const add = (e: SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); act.run(async () => {
    await write(supabase.from('learner_placements').insert({ learner_id: f.learner, location_id: f.site, starts_on: f.from, ends_on: f.to }));
    setF({ ...f, learner: '' }); onSaved();
  }, 'Placement saved.'); };
  if (loading && !data) return <Loading />;
  return (
    <form onSubmit={add} className="stack">
      <ErrorBanner msg={error ?? act.error} />
      <div className="grid2">
        <Field label="Learner"><select required value={f.learner} onChange={(e) => setF({ ...f, learner: e.target.value })}><option value="">Select…</option>{data?.learners.map((l) => <option key={l.id} value={l.id}>{l.full_name}</option>)}</select></Field>
        <Field label="Host employer"><select required value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })}><option value="">Select…</option>{data?.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="From"><input type="date" required value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" required min={f.from} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
      </div>
      {data && data.sites.length === 0 && <p className="muted" style={{ margin: 0 }}>No host employers yet. Add one as a location of type “Host employer (WIL)” first.</p>}
      <div><button className="btn primary" disabled={act.busy}>Assign</button></div>
    </form>
  );
}
