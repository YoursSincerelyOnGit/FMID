import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import type { LocationRow } from '../../lib/models';
import { LocationForm } from '../../components/LocationForm';
import { ErrorBanner, Loading, Modal, OkBanner, Page, Pill } from '../../components/ui';

/** Full management page (admin). Facilitators add venues while scheduling; managers manage them on their dashboard. */
export default function AdminLocations() {
  const { profile } = useAuth();
  const canManageAll = profile?.role === 'admin' || profile?.role === 'manager';
  const { data, error, loading, reload } = useLoad(() => query<LocationRow[]>(supabase.from('locations').select('*').order('name')), []);
  const act = useAction();
  const [editing, setEditing] = useState<LocationRow | 'new' | null>(null);
  const canEdit = (l: LocationRow) => canManageAll || l.created_by === profile?.id;

  const remove = (l: LocationRow) => {
    if (!window.confirm(`Delete "${l.name}"? This cannot be undone. A location that has been used by sessions cannot be deleted; retire it by unticking Active instead.`)) return;
    act.run(async () => { await write(supabase.from('locations').delete().eq('id', l.id)); reload(); }, `"${l.name}" deleted.`);
  };

  return (
    <Page title="Locations" sub="Training venues, exam centres and host employers. The radius is the geofence used for check-in."
      actions={<button className="btn primary" onClick={() => setEditing('new')}>Add location</button>}>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      {loading && !data ? <Loading /> : data?.map((l) => (
        <div key={l.id} className="card row between">
          <div><strong>{l.name}</strong> {!l.is_active && <Pill>inactive</Pill>} {l.created_by === profile?.id && <Pill tone="info">added by you</Pill>}
            <div className="muted">{l.location_type.replace('_', ' ')} · {l.radius_meters} m{l.address ? ` · ${l.address}` : ''}</div></div>
          <div className="row">
            {canEdit(l) && <button className="btn" onClick={() => setEditing(l)}>Edit</button>}
            {canEdit(l) && <button className="btn danger" disabled={act.busy} onClick={() => remove(l)}>Delete</button>}
          </div>
        </div>))}
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing && editing !== 'new' ? 'Edit location' : 'Add location'} wide>
        {editing && <LocationForm initial={editing === 'new' ? null : editing} mapHeight={340} onCancel={() => setEditing(null)}
          onSaved={() => { setEditing(null); act.setOk('Location saved.'); reload(); }} />}
      </Modal>
    </Page>
  );
}
