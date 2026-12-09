import { MapContainer, TileLayer, Marker, CircleMarker, Polyline, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { useEffect } from 'react';
import 'leaflet/dist/leaflet.css';

export type LiveDriver = { id: string; lat: number; lng: number; status: 'AVAILABLE' | 'BUSY' | 'OFFLINE' | 'LOST' };
export type LiveMarker = {
  id: string; lat: number; lng: number;
  kind: 'pickup' | 'dropoff' | 'restaurant' | 'searching' | 'me'; label?: string;
};
export interface LiveMapProps {
  center: [number, number];
  zoom?: number;
  drivers?: LiveDriver[];
  markers?: LiveMarker[];
  polyline?: [number, number][];
  onClick?: (lat: number, lng: number) => void;
  height?: number | string;
}

const DRIVER_COLOR: Record<LiveDriver['status'], string> = {
  AVAILABLE: '#16a34a', BUSY: '#f97316', LOST: '#9ca3af', OFFLINE: '#9ca3af',
};
const MARKER_COLOR: Record<LiveMarker['kind'], string> = {
  pickup: '#2563eb', dropoff: '#dc2626', restaurant: '#7c3aed', searching: '#ef4444', me: '#0ea5e9',
};

const dot = (color: string) => L.divIcon({
  className: '',
  html: `<div style="width:16px;height:16px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 0 3px rgba(0,0,0,.5)"></div>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

function Clicks({ onClick }: { onClick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onClick(e.latlng.lat, e.latlng.lng) });
  return null;
}
function Recenter({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => { map.setView(center); }, [center[0], center[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Shared Leaflet map: driver dots, labelled markers, a route line, optional click handler. */
export function LiveMap({ center, zoom = 14, drivers = [], markers = [], polyline, onClick, height = 360 }: LiveMapProps) {
  return (
    // react-leaflet's MapContainer does not forward data-* props to its div, so the test id lives on a wrapper.
    <div data-testid="live-map" style={{ height, width: '100%' }}>
    <MapContainer center={center} zoom={zoom} style={{ height, width: '100%' }}>
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      <Recenter center={center} />
      {onClick && <Clicks onClick={onClick} />}
      {polyline && polyline.length > 1 && <Polyline positions={polyline} pathOptions={{ color: '#2563eb', weight: 4 }} />}
      {markers.map((m) => (
        <Marker key={m.id} position={[m.lat, m.lng]} icon={dot(MARKER_COLOR[m.kind])}>
          {m.label && <Tooltip>{m.label}</Tooltip>}
        </Marker>
      ))}
      {drivers.map((d) => (
        <CircleMarker
          key={d.id}
          center={[d.lat, d.lng]}
          radius={6}
          pathOptions={{ color: DRIVER_COLOR[d.status], fillColor: DRIVER_COLOR[d.status], fillOpacity: 0.9 }}
        />
      ))}
    </MapContainer>
    </div>
  );
}
