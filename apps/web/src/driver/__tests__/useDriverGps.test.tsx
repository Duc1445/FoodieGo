import { renderHook, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ping = vi.fn();
vi.mock('../../shared/services/live.api', () => ({ ping: (...a: unknown[]) => ping(...a) }));
import { useDriverGps } from '../hooks/useDriverGps';

let n = 0;
beforeEach(() => {
  vi.useFakeTimers();
  n = 0;
  ping.mockReset().mockResolvedValue({ accepted: 1, dropped: 0 });
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (ok: (p: unknown) => void) =>
        ok({ coords: { latitude: 16 + 0.0001 * ++n, longitude: 108, heading: null, speed: null } }),
    },
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(3000); }); };

describe('useDriverGps', () => {
  it('pings every 3000 ms', async () => {
    renderHook(() => useDriverGps(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(2999); });
    expect(ping).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(ping).toHaveBeenCalledTimes(1);
    await tick();
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it('queues on failure and replays once, in order', async () => {
    renderHook(() => useDriverGps(true));
    ping.mockRejectedValue(new Error('net'));
    await tick(); await tick();
    ping.mockResolvedValue({ accepted: 3, dropped: 0 });
    await tick();
    const last = ping.mock.calls.at(-1)![0];
    expect(last.pings.map((p: { lat: number }) => p.lat)).toEqual([16.0001, 16.0002, 16.0003]);
    await tick();
    expect(ping.mock.calls.at(-1)![0].pings).toBeUndefined(); // queue emptied
  });

  it('keeps at most 200 points, dropping the oldest', async () => {
    renderHook(() => useDriverGps(true));
    ping.mockRejectedValue(new Error('net'));
    for (let i = 0; i < 205; i++) await tick();
    ping.mockResolvedValue({ accepted: 200, dropped: 0 });
    await tick();
    const { pings } = ping.mock.calls.at(-1)![0];
    expect(pings).toHaveLength(200);
    expect(pings[0].lat).toBeCloseTo(16 + 0.0001 * 7, 6);
  });
});
