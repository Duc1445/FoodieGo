import { LiveMap } from './LiveMap';

export interface LatLngValue { lat: number; lng: number }

const DEFAULT_CENTER: [number, number] = [16.0544, 108.2022]; // Da Nang

/** Click-to-pick coordinate map. */
export function LatLngPicker({ value, onChange, height = 240 }: {
  value: LatLngValue | null;
  onChange: (v: LatLngValue) => void;
  height?: number | string;
}) {
  return (
    <LiveMap
      center={value ? [value.lat, value.lng] : DEFAULT_CENTER}
      height={height}
      markers={value ? [{ id: 'picked', lat: value.lat, lng: value.lng, kind: 'dropoff' }] : []}
      onClick={(lat, lng) => onChange({ lat, lng })}
    />
  );
}
