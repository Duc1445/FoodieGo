import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { RideBookingPage } from '../RideBookingPage';
import * as live from '../../../shared/services/live.api';

vi.mock('../../../shared/services/live.api', () => ({ quoteRide: vi.fn(), createRide: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('../../../shared/components/LiveMap', () => ({
  LiveMap: ({ onClick }: { onClick?: (a: number, b: number) => void }) => (
    <div>
      <button onClick={() => onClick?.(16.05, 108.2)}>map-a</button>
      <button onClick={() => onClick?.(16.07, 108.22)}>map-b</button>
    </div>
  ),
}));

const quote = (over = {}) => ({
  quoteId: 'q1', cityId: 'danang', distanceM: 4200, fareVnd: 26000, surgeMultiplier: 1,
  expiresAtMs: Date.now() + 120000, polyline: [], ...over,
});

const pickTwo = () => {
  render(<MemoryRouter><RideBookingPage /></MemoryRouter>);
  fireEvent.click(screen.getByText('map-a'));
  fireEvent.click(screen.getByText('map-b'));
};

describe('RideBookingPage', () => {
  beforeEach(() => vi.resetAllMocks());

  it('quotes after two points and shows distance, fare and surge badge', async () => {
    vi.mocked(live.quoteRide).mockResolvedValue(quote({ surgeMultiplier: 1.5 }));
    pickTwo();
    expect(await screen.findByText('4,2 km · 26.000đ')).toBeTruthy();
    expect(screen.getByText('⚡×1,5')).toBeTruthy();
    expect(live.quoteRide).toHaveBeenCalledWith({ lat: 16.05, lng: 108.2 }, { lat: 16.07, lng: 108.22 });
  });

  it('books with the quoteId', async () => {
    vi.mocked(live.quoteRide).mockResolvedValue(quote());
    vi.mocked(live.createRide).mockResolvedValue({ data: { id: 'o1' } });
    pickTwo();
    fireEvent.click(await screen.findByText('Đặt xe', { selector: 'button' }));
    await waitFor(() => expect(live.createRide).toHaveBeenCalledWith(
      expect.objectContaining({ quoteId: 'q1', paymentMethod: 'cash' })));
  });

  it('shows the new price on 409 QUOTE_EXPIRED and asks to click again', async () => {
    vi.mocked(live.quoteRide).mockResolvedValue(quote());
    vi.mocked(live.createRide).mockRejectedValue({
      response: { status: 409, data: { code: 'QUOTE_EXPIRED', quote: quote({ quoteId: 'q2', fareVnd: 31000 }) } },
    });
    pickTwo();
    fireEvent.click(await screen.findByText('Đặt xe', { selector: 'button' }));
    expect(await screen.findByText('4,2 km · 31.000đ')).toBeTruthy();
    expect(screen.getByTestId('quote-expired').textContent).toContain('bấm Đặt xe lại');
  });
});
