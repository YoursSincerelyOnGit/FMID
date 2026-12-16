import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import { Empty, ErrorBanner, Field, Loading, OkBanner, Page } from '../../components/ui';

type Opt = { id: string; name: string };
type Pl = { id: string; starts_on: string; ends_on: string; profiles: { full_name: string | null } | null; locations: { name: string } | null };

export default function AdminPlacements() {
  const { data, error, loading, reload } = useLoad(async () => {
    const [learners, sites, placements] = await Promise.all([
      query<{ id: string; full_name: string | null }[]>(supabase.from('profiles').select('id, full_name').eq('role', 'learner').eq('is_active', true).order('full_name')),
      query<Opt[]>(supabase.from('locations').select('id, name').eq('location_type', 'host_employer').eq('is_active', true).order('name')),
      query<Pl[]>(supabase.from('learner_placements').select('id, starts_on, ends_on, profiles!learner_placements_learner_id_fkey(full_name), locations(name)').order('starts_on', { ascending: false })),
    ]);
    return { learners, sites, placements };
  }, []);
  const act = useAction();
  const [f, setF] = useState({ learner: '', site: '', from: '', to: '' });
  const add = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    await write(supabase.from('learner_placements').insert({ learner_id: f.learner, location_id: f.site, starts_on: f.from, ends_on: f.to })); setF({ ...f, learner: '' }); reload();
  }, 'Placement saved.'); };
  if (loading && !data) return <Loading />;
  return (
    <Page title="WIL Placements" sub="For sessions verified by 'host site', each learner is geofenced against their own host employer for these dates. Add host employers on the Locations page first.">
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <form onSubmit={add} className="card stack"><div className="grid3">
        <Field label="Learner"><select required value={f.learner} onChange={(e) => setF({ ...f, learner: e.target.value })}><option value="">Select…</option>{data?.learners.map((l) => <option key={l.id} value={l.id}>{l.full_name}</option>)}</select></Field>
        <Field label="Host employer"><select required value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })}><option value="">Select…</option>{data?.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="From"><input type="date" required value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" required min={f.from} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
      </div><div><button className="btn primary" disabled={act.busy}>Assign</button></div></form>
      {!data?.placements.length ? <Empty icon="briefcase">No placements yet.</Empty> : (
        <div className="tablewrap"><table><thead><tr><th>Learner</th><th>Host employer</th><th>Dates</th><th /></tr></thead>
          <tbody>{data.placements.map((p) => <tr key={p.id}><td>{p.profiles?.full_name}</td><td>{p.locations?.name}</td><td>{p.starts_on} → {p.ends_on}</td>
            <td><button className="btn danger" onClick={() => act.run(async () => { await write(supabase.from('learner_placements').delete().eq('id', p.id)); reload(); })}>Remove</button></td></tr>)}</tbody></table></div>)}
    </Page>
  );
}
