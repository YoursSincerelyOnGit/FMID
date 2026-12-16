import { useState } from 'react';
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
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
function Recenter({ pos }: { pos: Pos }) { const map = useMap(); map.setView(pos, map.getZoom()); return null; }
function LocateMe({ onPick }: { onPick: (p: Pos) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="btn" disabled={busy} style={{ position: 'absolute', top: 10, right: 10, zIndex: 1000 }}
      onClick={() => { setBusy(true); navigator.geolocation.getCurrentPosition((p) => { onPick([p.coords.latitude, p.coords.longitude]); setBusy(false); }, () => { alert('Could not get your location.'); setBusy(false); }, { enableHighAccuracy: true }); }}>
      {busy ? 'Locating…' : <><Icon name="locate" /> Use my location</>}</button>
  );
}

/** Click the map (or "Use my location") to set the point; the circle shows the geofence radius. */
export function LocationMap({ position, radius, onPick, height = 420 }: { position: Pos; radius: number; onPick: (p: Pos) => void; height?: number }) {
  return (
    <div style={{ height, border: '1px solid var(--line)', borderRadius: 6, overflow: 'hidden', position: 'relative' }}>
      <MapContainer center={position} zoom={16} style={{ height: '100%', width: '100%' }}>
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="© OpenStreetMap contributors" />
        <ClickToSet onPick={onPick} /><Recenter pos={position} />
        <Marker position={position} />
        <Circle center={position} radius={radius} pathOptions={{ color: '#171C8F', fillOpacity: 0.15 }} />
        <LocateMe onPick={onPick} />
      </MapContainer>
    </div>
  );
}

function FitAll({ points }: { points: Pos[] }) {
  const map = useMap();
  if (points.length === 1) map.setView(points[0], 14);
  else if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [30, 30] });
  return null;
}
/** Read-only map with every location on it (manager dashboard). */
export function LocationsMap({ locations, height = 300 }: { locations: { id: string; name: string; latitude: number; longitude: number; radius_meters: number }[]; height?: number }) {
  const pts = locations.map((l) => [l.latitude, l.longitude] as Pos);
  return (
    <div style={{ height, border: '1px solid var(--line)', borderRadius: 6, overflow: 'hidden' }}>
      <MapContainer center={pts[0] ?? [-28.7282, 24.7499]} zoom={6} style={{ height: '100%', width: '100%' }}>
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="© OpenStreetMap contributors" />
        <FitAll points={pts} />
        {locations.map((l) => (
          <Marker key={l.id} position={[l.latitude, l.longitude]}><Popup>{l.name} · {l.radius_meters} m</Popup></Marker>))}
      </MapContainer>
    </div>
  );
}
