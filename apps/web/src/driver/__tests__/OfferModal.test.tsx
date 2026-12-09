import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ currentOffer: vi.fn(), acceptOffer: vi.fn(), declineOffer: vi.fn() }));
vi.mock('../../shared/services/live.api', () => api);
vi.mock('../../shared/realtime/useRealtime', () => ({ useRealtime: () => ({ connected: true }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
import { OfferModal } from '../components/OfferModal';

const offer = (ms: number) => ({
  orderId: 'o1', serviceType: 'RIDE', distanceM: 3000, fareVnd: 20000, cashToCollectVnd: 20000, expiresAtMs: Date.now() + ms,
});
const mount = async () => {
  render(<MemoryRouter><OfferModal /></MemoryRouter>);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
};

beforeEach(() => {
  vi.useFakeTimers();
  api.acceptOffer.mockReset().mockResolvedValue({});
  api.declineOffer.mockReset().mockResolvedValue({});
});
afterEach(() => vi.useRealTimers());

describe('OfferModal', () => {
  it('restores the pending offer on mount and counts down', async () => {
    api.currentOffer.mockResolvedValue({ data: offer(15000) });
    await mount();
    expect(screen.getByTestId('offer-countdown').textContent).toContain('15');
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByTestId('offer-countdown').textContent).toContain('10');
  });

  it('accept and decline call the API', async () => {
    api.currentOffer.mockResolvedValue({ data: offer(15000) });
    await mount();
    await act(async () => { fireEvent.click(screen.getByText('Nhận')); });
    expect(api.acceptOffer).toHaveBeenCalledWith('o1');
    api.currentOffer.mockResolvedValue({ data: offer(15000) });
    api.declineOffer.mockClear();
    await mount();
    await act(async () => { fireEvent.click(screen.getAllByText('Từ chối').at(-1)!); });
    expect(api.declineOffer).toHaveBeenCalledWith('o1');
  });

  it('closes itself on expiry', async () => {
    api.currentOffer.mockResolvedValue({ data: offer(2000) });
    await mount();
    expect(screen.queryByTestId('offer-countdown')).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(screen.queryByTestId('offer-countdown')).toBeNull();
  });
});
