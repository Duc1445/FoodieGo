import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const gps = vi.fn();
vi.mock('../hooks/useDriverGps', () => ({ useDriverGps: (e: boolean) => gps(e) }));
vi.mock('../components/OfferModal', () => ({ OfferModal: () => null }));
vi.mock('../../shared/services/live.api', () => ({ getMyLocation: () => Promise.resolve({ online: '1' }) }));

import { DriverLayout } from '../layouts/DriverLayout';
import { useDriverStore } from '../stores/useDriverStore';

describe('DriverLayout GPS', () => {
  beforeEach(() => { gps.mockClear(); useDriverStore.setState({ online: true, driving: false }); });

  it('keeps GPS enabled from the layout while the driver is online, independent of the dashboard page', () => {
    render(<MemoryRouter initialEntries={['/driver/active']}><DriverLayout /></MemoryRouter>);
    expect(gps).toHaveBeenCalledWith(true);
  });

  it('disables GPS while the test-drive simulator drives', () => {
    useDriverStore.setState({ online: true, driving: true });
    render(<MemoryRouter initialEntries={['/driver/active']}><DriverLayout /></MemoryRouter>);
    expect(gps).toHaveBeenLastCalledWith(false);
  });
});
