import { useEffect, useState } from 'react';
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Icon } from './Icon';

// Leaflet's default marker images do not resolve under Vite: point them at the CDN copies.
delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});
type Pos = [number, number];

function ClickToSet({ onPick }: { onPick: (p: Pos) => void }) { useMapEvents({ click: (e) => onPick([e.latlng.lat, e.latlng.lng]) }); return null; }
function Recenter({ pos }: { pos: Pos }) {
  const map = useMap();
  useEffect(() => { map.setView(pos, map.getZoom()); }, [map, pos]);
  return null;
}
function LocateMe({ onPick }: { onPick: (p: Pos) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="btn" disabled={busy} style={{ position: 'absolute', top: 10, right: 10, zIndex: 1000 }}
      onClick={() => { setBusy(true); navigator.geolocation.getCurrentPosition((p) => { onPick([p.coords.latitude, p.coords.longitude]); setBusy(false); }, () => { alert('Could not get your location.'); setBusy(false); }, { enableHighAccuracy: true }); }}>
      {busy ? 'Locating…' : <><Icon name="locate" /> Use my location</>}</button>
  );
}

/** Click the map (or "Use my location") to set the point; the circle shows the geofence radius. */
const defaultCenter: Pos = [-28.7282, 24.7499];

export function LocationMap({ position, radius, onPick }: { position: Pos | null; radius: number; onPick: (p: Pos) => void }) {
  return (
    <div style={{ height: 420, border: '1px solid var(--line)', borderRadius: 6, overflow: 'hidden', position: 'relative' }}>
      <MapContainer center={position ?? defaultCenter} zoom={15} style={{ height: '100%', width: '100%' }}>
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="© OpenStreetMap contributors" />
        <ClickToSet onPick={onPick} /><Recenter pos={position ?? defaultCenter} />
        {position && <><Marker position={position} />
          <Circle center={position} radius={radius} pathOptions={{ color: '#171C8F', fillOpacity: 0.15 }} /></>}
        <LocateMe onPick={onPick} />
      </MapContainer>
    </div>
  );
}
