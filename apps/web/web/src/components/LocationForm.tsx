import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useAction } from '../lib/useLoad';
import { query } from '../lib/api/rpc';
import { friendlyDbError } from '../lib/dbErrors';
import type { LocationRow } from '../lib/models';
import { LocationMap } from './LocationMap';
import { ErrorBanner, Field } from './ui';

const LOCATION_TYPES = [['training_venue', 'Training venue'], ['exam_centre', 'Exam centre'], ['host_employer', 'Host employer (WIL)'], ['other', 'Other']] as const;
const FACILITATOR_MAX_RADIUS = 500;   // keep in step with the locations_insert/update policies (migration 20261117100000)
const KIMBERLEY: [number, number] = [-28.7282, 24.7499];   // click the map or "Use my location" to move the point

/**
 * Add or edit one location. Used on the admin Locations page, inside the session forms (add a venue while scheduling)
 * and on the manager dashboard. Who can do what is enforced by RLS; this form only mirrors it:
 *   admin / manager : any location, radius up to 10 km
 *   facilitator     : add; edit only their own; radius capped at 500 m
 */
export function LocationForm({ initial, onSaved, onCancel, mapHeight = 300 }: { initial?: LocationRow | null; onSaved: (id: string) => void; onCancel?: () => void; mapHeight?: number }) {
  const { profile } = useAuth();
  const canManageAll = profile?.role === 'admin' || profile?.role === 'manager';
  const maxRadius = canManageAll ? 10000 : FACILITATOR_MAX_RADIUS;
  const act = useAction();
  const [f, setF] = useState({ name: initial?.name ?? '', address: initial?.address ?? '', location_type: initial?.location_type ?? 'training_venue',
    radius_meters: initial?.radius_meters ?? 100, is_active: initial?.is_active ?? true });
  const [pos, setPos] = useState<[number, number]>(initial ? [initial.latitude, initial.longitude] : KIMBERLEY);

  const save = (e: SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); act.run(async () => {
    const row = { name: f.name.trim(), address: f.address.trim() || null, location_type: f.location_type, radius_meters: f.radius_meters, is_active: f.is_active, latitude: pos[0], longitude: pos[1] };
    if (initial) {
      const { error } = await supabase.from('locations').update(row).eq('id', initial.id);
      if (error) throw new Error(friendlyDbError(error));
      onSaved(initial.id);
    } else {
      const made = await query<{ id: string }>(supabase.from('locations').insert(row).select('id').single());
      onSaved(made.id);
    }
  }); };

  return (
    <form onSubmit={save} className="stack">
      <ErrorBanner msg={act.error} />
      <Field label="Name"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Address (optional)"><input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
      <div className="grid2">
        <Field label="Type"><select value={f.location_type} onChange={(e) => setF({ ...f, location_type: e.target.value })}>{LOCATION_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label={`Radius (m, 10–${maxRadius})`}><input type="number" min={10} max={maxRadius} required value={f.radius_meters} onChange={(e) => setF({ ...f, radius_meters: Number(e.target.value) })} /></Field>
      </div>
      <label className="row"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> Active</label>
      <p className="muted" style={{ margin: 0 }}>Point: {pos[0].toFixed(5)}, {pos[1].toFixed(5)}. Click the map or use “Use my location”; the circle is the check-in radius.</p>
      <LocationMap position={pos} radius={f.radius_meters} onPick={setPos} height={mapHeight} />
      <div className="row"><button className="btn primary" disabled={act.busy}>{initial ? 'Save changes' : 'Create location'}</button>{onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}
