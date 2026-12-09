import { render, screen, act, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ liveCities: vi.fn(), liveSnapshot: vi.fn(), adminResolve: vi.fn(), demo: vi.fn() }));
vi.mock('../../shared/services/live.api', () => api);
let mapProps: any;
vi.mock('../../shared/components/LiveMap', () => ({ LiveMap: (p: unknown) => { mapProps = p; return <div /> ; } }));
vi.mock('../../shared/realtime/useRealtime', () => ({ useRealtime: () => ({ connected: true }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { LiveMapPage } from '../pages/LiveMapPage';

beforeEach(() => {
  vi.stubEnv('VITE_DEMO_MODE', 'true');
  Object.values(api).forEach((f) => f.mockReset());
  api.liveCities.mockResolvedValue([{ id: 'danang', name: 'Đà Nẵng', enabled: true, center: [16.05, 108.2] }]);
  api.liveSnapshot.mockResolvedValue({
    cityId: 'danang',
    drivers: [
      { id: 'a', lat: 1, lng: 1, status: 'AVAILABLE', lost: false },
      { id: 'b', lat: 1, lng: 1, status: 'BUSY', lost: false },
      { id: 'c', lat: 1, lng: 1, status: 'AVAILABLE', lost: true },
    ],
    searching: [{ orderId: 'o9', lat: 1, lng: 1, serviceType: 'RIDE' }],
    surge: 1.5,
    dispatchers: { 'dispatch-1': true, 'dispatch-2': false },
    stuck: ['stuck-order-1'],
  });
  api.adminResolve.mockResolvedValue({});
  api.demo.mockResolvedValue({});
});
const mount = async () => { render(<LiveMapPage />); await act(async () => {}); };

describe('LiveMapPage', () => {
  it('maps drivers, surge and dispatcher health', async () => {
    await mount();
    expect(mapProps.drivers.map((d: any) => d.status)).toEqual(['AVAILABLE', 'BUSY', 'LOST']);
    expect(mapProps.markers).toHaveLength(1);
    expect(screen.getByTestId('surge').textContent).toContain('1.50');
    expect(screen.getByText(/dispatch-1: sống/)).toBeTruthy();
    expect(screen.getByText(/dispatch-2: chết/)).toBeTruthy();
  });

  it('peak button calls demo with the city', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByText('Giờ cao điểm')); });
    expect(api.demo).toHaveBeenCalledWith('peak', { city: 'danang' });
  });

  it('stuck orders can be resolved', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('khách hủy');
    await mount();
    await act(async () => { fireEvent.click(screen.getByText('Đánh dấu đã giao')); });
    expect(api.adminResolve).toHaveBeenCalledWith('stuck-order-1', 'DELIVERED', expect.any(String));
    expect(screen.queryByText('Đánh dấu đã giao')).toBeNull();
  });

  it('cancel passes the reason', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('khách hủy');
    await mount();
    await act(async () => { fireEvent.click(screen.getByText('Hủy kèm lý do')); });
    expect(api.adminResolve).toHaveBeenCalledWith('stuck-order-1', 'CANCELLED', 'khách hủy');
  });
});
