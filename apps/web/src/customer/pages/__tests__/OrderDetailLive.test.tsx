import { render, screen, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import type { RealtimeMessage } from '../../../shared/realtime/types';

let onMsg: (m: RealtimeMessage) => void = () => {};
let isConnected = false;
vi.mock('../../../shared/realtime/useRealtime', () => ({
  useRealtime: (o: { onMessage: (m: RealtimeMessage) => void }) => { onMsg = o.onMessage; return { connected: isConnected }; },
}));
vi.mock('../../../shared/components/LiveMap', () => ({
  LiveMap: ({ drivers }: { drivers?: { lat: number; lng: number }[] }) => (
    <div data-testid="map">{drivers?.map((d) => `${d.lat},${d.lng}`).join('|')}</div>
  ),
}));
vi.mock('../../../shared/services/order.api', () => ({ OrderAPI: { getOrderDetail: vi.fn(), updateOrderStatus: vi.fn() } }));
vi.mock('../../../shared/services/restaurant.api', () => ({ RestaurantAPI: { getRestaurantById: vi.fn() } }));
vi.mock('../../../shared/services/review.api', () => ({ ReviewAPI: { getReviewByOrderId: vi.fn().mockResolvedValue(null) } }));
vi.mock('../../../shared/services/chat.api', async (orig) => ({
  ...(await orig<typeof import('../../../shared/services/chat.api')>()),
  ChatAPI: { getMessages: vi.fn().mockResolvedValue([]), sendMessage: vi.fn() },
}));

import { OrderDetailPage } from '../OrderDetailPage';
import { OrderAPI } from '../../../shared/services/order.api';

const order = {
  id: 'o123456789', userId: 'u', restaurantId: '', status: 'ASSIGNED', serviceType: 'RIDE',
  subtotal: 0, deliveryFee: 0, tax: 0, discount: 0, total: 26000, createdAt: new Date().toISOString(),
  items: [], pickup: { lat: 16.05, lng: 108.2 }, dropoff: { lat: 16.07, lng: 108.22 }, driverId: 'd1', distanceM: 4200,
};

const mount = () => {
  window.history.pushState({}, '', '/orders/o1');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}><BrowserRouter><Routes>
      <Route path="/orders/:id" element={<OrderDetailPage />} />
    </Routes></BrowserRouter></QueryClientProvider>,
  );
};

describe('OrderDetail live tracking', () => {
  beforeEach(() => { vi.mocked(OrderAPI.getOrderDetail).mockResolvedValue(order as never); isConnected = false; });
  afterEach(() => vi.useRealTimers());

  it('moves the driver marker on DriverLocation and shows RIDE label', async () => {
    mount();
    expect((await screen.findByTestId('order-status-label')).textContent).toBe('Tài xế đang tới');
    expect(screen.getByTestId('map').textContent).toBe('');
    act(() => onMsg({ type: 'DriverLocation', ts: 1, orderId: 'o1', driverId: 'd1', lat: 16.06, lng: 108.21 }));
    expect(screen.getByTestId('map').textContent).toBe('16.06,108.21');
    act(() => onMsg({ type: 'DriverLocation', ts: 2, orderId: 'o1', driverId: 'd1', lat: 16.061, lng: 108.211 }));
    expect(screen.getByTestId('map').textContent).toBe('16.061,108.211');
  });

  it('polls every 5 s while the socket is not connected', async () => {
    mount();
    await screen.findByTestId('order-status-label');
    const calls = vi.mocked(OrderAPI.getOrderDetail).mock.calls.length;
    await new Promise((r) => setTimeout(r, 5200));
    expect(vi.mocked(OrderAPI.getOrderDetail).mock.calls.length).toBeGreaterThan(calls);
  }, 10000);
});
