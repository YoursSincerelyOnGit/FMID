import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import type { LocationRow } from '../../lib/models';
import { LocationMap } from '../../components/LocationMap';
import { Empty, ErrorBanner, Field, Loading, OkBanner, Page, Pill } from '../../components/ui';

const TYPES = [['training_venue', 'Training venue'], ['exam_centre', 'Exam centre'], ['host_employer', 'Host employer (WIL)'], ['other', 'Other']] as const;
const FACILITATOR_MAX_RADIUS = 500;   // keep in step with the locations_insert/update policies (migration 20261117100000)
const blank = { id: '', name: '', address: '', location_type: 'training_venue', radius_meters: 100, is_active: true };
const geocoder = import.meta.env.VITE_GEOCODER_URL as string | undefined;
type AddressMatch = { display_name: string; lat: string; lon: string };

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
  const addressSearch = useAction();
  const [f, setF] = useState(blank);
  const [editorOpen, setEditorOpen] = useState(false);
  const [pos, setPos] = useState<[number, number] | null>(null);
  const [matches, setMatches] = useState<AddressMatch[] | null>(null);
  const [filter, setFilter] = useState('');
  const canEdit = (l: LocationRow) => canManageAll || l.created_by === profile?.id;
  const canDelete = canEdit;   // same rule: staff manage everything, a facilitator manages what they added (policy locations_delete)
  const reset = () => { setF(blank); setPos(null); setMatches(null); addressSearch.setError(null); };
  const edit = (l: LocationRow) => {
    reset(); setF({ id: l.id, name: l.name, address: l.address ?? '', location_type: l.location_type, radius_meters: l.radius_meters, is_active: l.is_active });
    setPos([l.latitude, l.longitude]);
  };
  const findAddress = () => addressSearch.run(async () => {
    if (!geocoder || !f.address.trim()) return;
    setMatches(null);
    const url = new URL(geocoder, window.location.origin);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('countrycodes', 'za');
    url.searchParams.set('limit', '5');
    url.searchParams.set('q', f.address.trim());
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8000), credentials: 'omit' });
      if (!response.ok) throw new Error();
      const rows: AddressMatch[] = await response.json();
      setMatches(rows.filter((row) => row.display_name && row.lat?.trim() && row.lon?.trim()
        && Math.abs(Number(row.lat)) <= 90 && Math.abs(Number(row.lon)) <= 180).slice(0, 5));
    } catch {
      throw new Error('Address search is unavailable. You can still pick a point on the map.');
    }
  });

  const save = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    if (!pos) throw new Error('Choose the location on the map before saving.');
    const row = { name: f.name, address: f.address || null, location_type: f.location_type, radius_meters: f.radius_meters, is_active: f.is_active, latitude: pos[0], longitude: pos[1] };
    await write(f.id ? supabase.from('locations').update(row).eq('id', f.id) : supabase.from('locations').insert(row));
    reset(); reload();
  }, 'Location saved.'); };

  const remove = (l: LocationRow) => {
    if (!window.confirm(`Delete "${l.name}"? This cannot be undone. A location that has been used by sessions cannot be deleted; retire it by unticking Active instead.`)) return;
    act.run(async () => {
      const deleted = await query<{ id: string }[]>(supabase.from('locations').delete().eq('id', l.id).select('id'));
      if (!deleted.length) throw new Error('This location could not be deleted.');
      if (f.id === l.id) reset();
      reload();
    }, `"${l.name}" deleted.`);
  };

  const filtered = (data ?? []).filter((l) => [l.name, l.address, TYPES.find(([type]) => type === l.location_type)?.[1]]
    .some((value) => value?.toLowerCase().includes(filter.trim().toLowerCase())));
  return (
    <Page title="Locations" sub="Manage venues used for attendance check-in."
      actions={<button type="button" className="btn primary" aria-expanded={editorOpen} aria-controls="location-editor" onClick={() => setEditorOpen(!editorOpen)}>
        {editorOpen ? 'Hide location form' : f.id ? 'Resume editing location' : 'Add location'}
      </button>}>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <div id="location-editor" hidden={!editorOpen}>
      <div className="grid2">
        <div>
          <form id="location-form" onSubmit={save} className="card stack">
            <h2 className="section-heading">{f.id ? 'Edit location' : 'Add location'}</h2>
            <Field label="Name"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Address or place name"><input value={f.address} disabled={addressSearch.busy} onChange={(e) => { setF({ ...f, address: e.target.value }); setMatches(null); addressSearch.setError(null); }} /></Field>
            {geocoder && <button type="button" className="btn" disabled={addressSearch.busy || !f.address.trim()} onClick={findAddress}>{addressSearch.busy ? 'Searching…' : 'Find on map'}</button>}
            <ErrorBanner msg={addressSearch.error} />
            {matches && (matches.length ? <ul className="address-results">{matches.map((match, i) => (
              <li key={i}><button type="button" className="btn" onClick={() => {
                setPos([Number(match.lat), Number(match.lon)]); setF({ ...f, address: match.display_name }); setMatches(null);
              }}>{match.display_name}</button></li>
            ))}</ul> : <p className="muted">No matches. Try a different address or pick a point on the map.</p>)}
            <div className="grid2">
              <Field label="Type"><select value={f.location_type} onChange={(e) => setF({ ...f, location_type: e.target.value })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
              <Field label="Check-in radius (metres)"><input type="number" min={10} max={maxRadius} required value={f.radius_meters} onChange={(e) => setF({ ...f, radius_meters: Number(e.target.value) })} /></Field>
            </div>
            <label className="row"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> Active</label>
            <p className="muted" role="status">{pos ? 'Map pin set.' : 'Choose a point on the map.'}</p>
            <div className="row"><button className="btn primary" disabled={act.busy || addressSearch.busy}>{f.id ? 'Save changes' : 'Create location'}</button>{f.id && <button type="button" className="btn" disabled={addressSearch.busy} onClick={reset}>Cancel edit</button>}</div>
          </form>
        </div>
        {editorOpen && <LocationMap position={pos} radius={f.radius_meters} onPick={setPos} />}
      </div>
      </div>
      <h2>Saved locations</h2>
      <div className="card"><Field label="Search saved locations"><input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Name, address or type" /></Field></div>
      {loading && !data ? <Loading /> : filtered.length ? filtered.map((l) => (
            <div key={l.id} className="card row between">
              <div><strong>{l.name}</strong> {!l.is_active && <Pill>Inactive</Pill>}
                <div className="muted">{[l.address, TYPES.find(([type]) => type === l.location_type)?.[1], `${l.radius_meters} m`].filter(Boolean).join(' · ')}</div></div>
              <div className="row">
                {canEdit(l) && <button className="btn" disabled={addressSearch.busy} onClick={() => {
                  edit(l);
                  setEditorOpen(true);
                  requestAnimationFrame(() => document.getElementById('location-form')?.scrollIntoView());
                }}>Edit</button>}
                {canDelete(l) && <details className="secondary-actions"><summary>More actions</summary>
                  <button className="btn quiet" disabled={act.busy} onClick={() => remove(l)}>Delete location</button>
                </details>}
              </div>
            </div>)) : <Empty icon="pin">No matching locations.</Empty>}
    </Page>
  );
}
