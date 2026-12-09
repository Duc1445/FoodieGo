import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CheckoutPage } from '../CheckoutPage';
import { useCartStore } from '../../../shared/stores/useCartStore';
import { useAuthStore } from '../../../shared/stores/useAuthStore';
import { AuthAPI } from '../../../shared/services/auth.api';
import * as live from '../../../shared/services/live.api';

vi.mock('../../../shared/stores/useCartStore');
vi.mock('../../../shared/stores/useAuthStore');
vi.mock('../../../shared/services/auth.api');
vi.mock('../../../shared/services/checkout.api');
vi.mock('../../../shared/services/live.api', () => ({ getDeliveryQuote: vi.fn() }));
vi.mock('../../../shared/components/LatLngPicker', () => ({ LatLngPicker: () => <div /> }));
vi.mock('../../../shared/components/LiveMap', () => ({ LiveMap: () => <div /> }));

const addr = (over = {}) => ({ id: 'a1', userId: 'u1', address: '1 Test', phone: '09', isDefault: true, isActive: true, ...over });

const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><CheckoutPage /></MemoryRouter>
  </QueryClientProvider>,
);

describe('Checkout delivery fee', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    const store = { getUser: () => ({ id: 'u1' }) };
    vi.mocked(useAuthStore).mockImplementation(((sel?: any) => (sel ? sel(store) : store)) as any);
    (useAuthStore as any).getState = () => store;
    vi.mocked(useCartStore).mockReturnValue({
      items: [{ id: '1', name: 'Burger', quantity: 1, price: 50000 }],
      summary: { totalPrice: 50000, totalItems: 1 }, version: 1, actions: {}, restaurant: { id: 'r1' },
    } as any);
  });

  it('shows the distance-based fee and surge badge from getDeliveryQuote', async () => {
    vi.mocked(AuthAPI.getAddresses).mockResolvedValue([addr({ latitude: 16.05, longitude: 108.2 })] as any);
    vi.mocked(live.getDeliveryQuote).mockResolvedValue({ distanceM: 3100, deliveryFee: 22000, surgeMultiplier: 1.5, cityId: 'danang' });
    mount();
    await waitFor(() => expect(screen.getByTestId('delivery-fee').textContent).toBe('22.000đ'));
    expect(screen.getByTestId('delivery-surge').textContent).toContain('⚡×1,5');
    expect(live.getDeliveryQuote).toHaveBeenCalledWith('a1');
  });

  it('offers the map picker when the address has no coordinates', async () => {
    vi.mocked(AuthAPI.getAddresses).mockResolvedValue([addr()] as any);
    mount();
    expect(await screen.findByText('Chọn vị trí trên bản đồ', { selector: 'button' })).toBeTruthy();
    expect(live.getDeliveryQuote).not.toHaveBeenCalled();
  });
});
