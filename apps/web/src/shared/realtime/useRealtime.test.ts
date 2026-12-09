import { renderHook, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../stores/useAuthStore';
import { useRealtime } from './useRealtime';

class FakeWS {
  static instances: FakeWS[] = [];
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  closed = false;
  url: string;
  protocols?: string[];
  constructor(url: string, protocols?: string[]) { this.url = url; this.protocols = protocols; FakeWS.instances.push(this); }
  close() { this.closed = true; this.onclose?.({ code: 1000 }); }
  drop() { this.onclose?.({ code: 1006 }); }
}

describe('useRealtime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWS.instances = [];
    vi.stubGlobal('WebSocket', FakeWS);
    window.history.pushState({}, '', '/admin');
    useAuthStore.setState({ tokens: { admin: 'tok-admin' } });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('reconnects after 1000ms then 2000ms', () => {
    renderHook(() => useRealtime({ city: 'danang', onMessage: () => {} }));
    expect(FakeWS.instances).toHaveLength(1);
    act(() => FakeWS.instances[0].drop());
    act(() => { vi.advanceTimersByTime(999); });
    expect(FakeWS.instances).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(1); });
    expect(FakeWS.instances).toHaveLength(2);
    act(() => FakeWS.instances[1].drop());
    act(() => { vi.advanceTimersByTime(1999); });
    expect(FakeWS.instances).toHaveLength(2);
    act(() => { vi.advanceTimersByTime(1); });
    expect(FakeWS.instances).toHaveLength(3);
  });

  it('does not reconnect after unmount', () => {
    const { unmount } = renderHook(() => useRealtime({ city: 'danang', onMessage: () => {} }));
    unmount();
    expect(FakeWS.instances[0].closed).toBe(true);
    act(() => { vi.advanceTimersByTime(60000); });
    expect(FakeWS.instances).toHaveLength(1);
  });

  it('sends token as subprotocol, city / orderId in the URL', () => {
    renderHook(() => useRealtime({ city: 'danang', orderId: 'o1', onMessage: () => {} }));
    const u = new URL(FakeWS.instances[0].url);
    expect(u.pathname).toBe('/ws');
    expect(u.searchParams.has('token')).toBe(false);
    expect(FakeWS.instances[0].protocols).toEqual(['bearer', 'tok-admin']);
    expect(u.searchParams.get('city')).toBe('danang');
    expect(u.searchParams.get('orderId')).toBe('o1');
  });

  it('unwraps a batch frame and delivers each item to onMessage', () => {
    const got: unknown[] = [];
    renderHook(() => useRealtime({ city: 'danang', onMessage: (m) => got.push(m) }));
    const items = [
      { type: 'LocationUpdated', ts: 1, driverId: 'd1', lat: 1, lng: 2 },
      { type: 'LocationUpdated', ts: 2, driverId: 'd2', lat: 3, lng: 4 },
    ];
    act(() => FakeWS.instances[0].onmessage?.({ data: JSON.stringify({ type: 'batch', items }) }));
    expect(got).toEqual(items);
    act(() => FakeWS.instances[0].onmessage?.({ data: JSON.stringify({ type: 'SurgeUpdated', ts: 3 }) }));
    expect(got).toHaveLength(3);
  });
});
