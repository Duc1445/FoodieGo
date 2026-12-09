import { render, screen, act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getMyLocation: vi.fn(), getRoute: vi.fn(), ping: vi.fn() }));
vi.mock('../../shared/services/live.api', () => api);
vi.mock('../../shared/components/LiveMap', () => ({
  LiveMap: ({ onClick }: { onClick: (a: number, b: number) => void }) => <button onClick={() => onClick(16.06, 108.2)}>map</button>,
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
import { TestDrivePanel } from '../components/TestDrivePanel';

beforeEach(() => {
  vi.useFakeTimers();
  api.getMyLocation.mockResolvedValue({ lat: '16.05', lng: '108.2' });
  api.getRoute.mockResolvedValue({ polyline: [[16.05, 108.2], [16.06, 108.2]], distanceM: 1100 });
  api.ping.mockReset().mockResolvedValue({});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe('TestDrivePanel', () => {
  it('is hidden outside demo mode', async () => {
    vi.stubEnv('VITE_DEMO_MODE', 'false');
    const { container } = render(<TestDrivePanel />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(container.innerHTML).toBe('');
  });

  it('routes to the clicked point and pings every 3 s', async () => {
    vi.stubEnv('VITE_DEMO_MODE', 'true');
    render(<TestDrivePanel />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { fireEvent.click(screen.getByText('map')); });
    expect(api.getRoute).toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByText('Bắt đầu lái thử')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(api.ping).toHaveBeenCalledTimes(2);
    expect(api.ping.mock.calls[1][0].lat).toBeGreaterThan(api.ping.mock.calls[0][0].lat);
  });
});
