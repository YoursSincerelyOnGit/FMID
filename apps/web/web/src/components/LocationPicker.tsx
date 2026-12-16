import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useLoad';
import { query } from '../lib/api/rpc';
import { LocationForm } from './LocationForm';
import { Modal } from './ui';

type Opt = { id: string; name: string };
const NEW = '__new__';

/**
 * A location dropdown that ends with "+ Add a new location". Choosing it opens the location form in a pop-up;
 * on save the list refreshes and the new location is selected. This is why locations no longer need a page of their own
 * for facilitators. `fallback` keeps a retired location selectable when editing an old session.
 */
export function LocationPicker({ value, onChange, required, fallback, label = 'Location' }: { value: string; onChange: (id: string) => void; required?: boolean; fallback?: Opt | null; label?: string }) {
  const { data, reload } = useLoad(() => query<Opt[]>(supabase.from('locations').select('id, name').eq('is_active', true).order('name')), []);
  const [adding, setAdding] = useState(false);
  const list = data ?? [];
  const withFallback = fallback && !list.some((l) => l.id === fallback.id) ? [...list, fallback] : list;
  return (
    <>
      <label className="f">{label}
        <select required={required} value={value} onChange={(e) => (e.target.value === NEW ? setAdding(true) : onChange(e.target.value))}>
          <option value="">Select…</option>
          {withFallback.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          <option value={NEW}>+ Add a new location…</option>
        </select>
      </label>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add a location" wide>
        <LocationForm onCancel={() => setAdding(false)} onSaved={(id) => { setAdding(false); reload(); onChange(id); }} />
      </Modal>
    </>
  );
}
