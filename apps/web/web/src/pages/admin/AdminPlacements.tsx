import { supabase } from '../../lib/supabase';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import { PlacementForm } from '../../components/PlacementForm';
import { Empty, ErrorBanner, Loading, OkBanner, Page } from '../../components/ui';

type Pl = { id: string; starts_on: string; ends_on: string; profiles: { full_name: string | null } | null; locations: { name: string } | null };

export default function AdminPlacements() {
  const { data, error, loading, reload } = useLoad(() => query<Pl[]>(supabase.from('learner_placements')
    .select('id, starts_on, ends_on, profiles!learner_placements_learner_id_fkey(full_name), locations(name)').order('starts_on', { ascending: false })), []);
  const act = useAction();
  if (loading && !data) return <Loading />;
  return (
    <Page title="WIL Placements" sub="For sessions verified by 'host site', each learner is geofenced against their own host employer for these dates. Add host employers on the Locations page first.">
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <div className="card"><PlacementForm onSaved={reload} /></div>
      {!data?.length ? <Empty>No placements yet.</Empty> : (
        <div className="tablewrap"><table><thead><tr><th>Learner</th><th>Host employer</th><th>Dates</th><th /></tr></thead>
          <tbody>{data.map((p) => <tr key={p.id}><td>{p.profiles?.full_name}</td><td>{p.locations?.name}</td><td>{p.starts_on} → {p.ends_on}</td>
            <td><button className="btn danger" onClick={() => act.run(async () => { await write(supabase.from('learner_placements').delete().eq('id', p.id)); reload(); })}>Remove</button></td></tr>)}</tbody></table></div>)}
    </Page>
  );
}
