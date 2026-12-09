import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-leaflet', () => {
  const Stub = ({ children }: any) => <div>{children}</div>;
  return { MapContainer: Stub, TileLayer: () => null, Marker: Stub, Tooltip: Stub, Polyline: () => null, CircleMarker: () => null, useMap: () => ({ setView() {} }), useMapEvents: () => null };
});

import { LiveMap } from './LiveMap';

describe('LiveMap', () => {
  it('exposes data-testid="live-map" on a real DOM element (MapContainer drops data-* props)', () => {
    const { getAllByTestId } = render(<LiveMap center={[16, 108]} />);
    expect(getAllByTestId('live-map')).toHaveLength(1);
  });
});
