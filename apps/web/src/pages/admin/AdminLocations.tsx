import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import type { LocationRow } from '../../lib/models';
import { LocationMap } from '../../components/LocationMap';
import { ErrorBanner, Field, Loading, OkBanner, Page, Pill } from '../../components/ui';

const TYPES = [['training_venue', 'Training venue'], ['exam_centre', 'Exam centre'], ['host_employer', 'Host employer (WIL)'], ['other', 'Other']] as const;
const FACILITATOR_MAX_RADIUS = 500;   // keep in step with the locations_insert/update policies (migration 20261117100000)
const blank = { id: '', name: '', address: '', location_type: 'training_venue', radius_meters: 100, is_active: true };

/**
 * Who can do what (enforced by RLS, the buttons below only mirror it):
 *   admin / manager : add, edit, delete any location
 *   facilitator     : add; edit and delete only locations they created; radius capped at 500 m
 */
export default function AdminLocations() {
  const { profile } = useAuth();
  const canManageAll = profile?.role === 'admin' || profile?.role === 'manager';
  const maxRadius = canManageAll ? 10000 : FACILITATOR_MAX_RADIUS;
  const { data, error, loading, reload } = useLoad(() => query<LocationRow[]>(supabase.from('locations').select('*').order('name')), []);
  const act = useAction();
  const [f, setF] = useState(blank);
  const [pos, setPos] = useState<[number, number]>([-28.7282, 24.7499]); // Kimberley; click the map or "Use my location"
  const canEdit = (l: LocationRow) => canManageAll || l.created_by === profile?.id;
  const canDelete = canEdit;   // same rule: staff manage everything, a facilitator manages what they added (policy locations_delete)
  const edit = (l: LocationRow) => { setF({ id: l.id, name: l.name, address: l.address ?? '', location_type: l.location_type, radius_meters: l.radius_meters, is_active: l.is_active }); setPos([l.latitude, l.longitude]); };

  const save = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    const row = { name: f.name, address: f.address || null, location_type: f.location_type, radius_meters: f.radius_meters, is_active: f.is_active, latitude: pos[0], longitude: pos[1] };
    await write(f.id ? supabase.from('locations').update(row).eq('id', f.id) : supabase.from('locations').insert(row));
    setF(blank); reload();
  }, 'Location saved.'); };

  const remove = (l: LocationRow) => {
    if (!window.confirm(`Delete "${l.name}"? This cannot be undone. A location that has been used by sessions cannot be deleted; retire it by unticking Active instead.`)) return;
    act.run(async () => { await write(supabase.from('locations').delete().eq('id', l.id)); if (f.id === l.id) setF(blank); reload(); }, `"${l.name}" deleted.`);
  };

  return (
    <Page title="Locations" sub={canManageAll ? 'Training venues, exam centres and host employers. The radius is the geofence used for check-in.' : 'Add a venue or exam centre you need. The radius is the geofence used for check-in (max 500 m for facilitators). You can edit or delete the locations you added.'}>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <div className="grid2">
        <div>
          <form onSubmit={save} className="card stack">
            <h3>{f.id ? 'Edit location' : 'Add location'}</h3>
            <Field label="Name"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Address (optional)"><input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
            <div className="grid2">
              <Field label="Type"><select value={f.location_type} onChange={(e) => setF({ ...f, location_type: e.target.value })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
              <Field label={`Radius (m, 10–${maxRadius})`}><input type="number" min={10} max={maxRadius} required value={f.radius_meters} onChange={(e) => setF({ ...f, radius_meters: Number(e.target.value) })} /></Field>
            </div>
            <label className="row"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> Active</label>
            <p className="muted" style={{ margin: 0 }}>Point: {pos[0].toFixed(5)}, {pos[1].toFixed(5)} (click the map or use “Use my location”)</p>
            <div className="row"><button className="btn primary" disabled={act.busy}>{f.id ? 'Save changes' : 'Create location'}</button>{f.id && <button type="button" className="btn" onClick={() => setF(blank)}>Cancel edit</button>}</div>
          </form>
          {loading && !data ? <Loading /> : data?.map((l) => (
            <div key={l.id} className="card row between">
              <div><strong>{l.name}</strong> {!l.is_active && <Pill>inactive</Pill>} {l.created_by === profile?.id && <Pill tone="info">added by you</Pill>}
                <div className="muted">{l.location_type.replace('_', ' ')} · {l.radius_meters} m</div></div>
              <div className="row">
                {canEdit(l) && <button className="btn" onClick={() => edit(l)}>Edit</button>}
                {canDelete(l) && <button className="btn danger" disabled={act.busy} onClick={() => remove(l)}>Delete</button>}
              </div>
            </div>))}
        </div>
        <LocationMap position={pos} radius={f.radius_meters} onPick={setPos} />
      </div>
    </Page>
  );
}
