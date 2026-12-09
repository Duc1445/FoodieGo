import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../stores/useAuthStore';
import type { AuthRole } from '../auth/session';
import type { RealtimeMessage } from './types';

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];

interface Options {
  city?: string;
  orderId?: string;
  onMessage: (msg: RealtimeMessage) => void;
}

// Same path-to-role rule as the axios interceptor in shared/api/api.ts.
const roleFromPath = (): AuthRole => {
  const p = window.location.pathname;
  if (p.startsWith('/admin')) return 'admin';
  if (p.startsWith('/merchant')) return 'merchant';
  if (p.startsWith('/driver')) return 'driver';
  return 'customer';
};

export function useRealtime({ city, orderId, onMessage }: Options): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  useEffect(() => {
    const token = useAuthStore.getState().getToken(roleFromPath());
    if (!token) return;

    const base = import.meta.env.VITE_REALTIME_URL ?? 'ws://localhost:3009';
    const qs = new URLSearchParams();
    if (city) qs.set('city', city);
    if (orderId) qs.set('orderId', orderId);
    // Token travels in Sec-WebSocket-Protocol (['bearer', token]), never in the URL.
    const url = `${base}/ws?${qs}`;

    let ws: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;

    const connect = () => {
      ws = new WebSocket(url, ['bearer', token]);
      ws.onopen = () => { attempt = 0; setConnected(true); };
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data as string) as RealtimeMessage;
          // The gateway coalesces admin traffic into {type:'batch', items:[...]} frames.
          if (msg.type === 'batch') msg.items.forEach((item) => handler.current(item));
          else handler.current(msg);
        } catch { /* ignore malformed frame */ }
      };
      ws.onclose = (e) => {
        setConnected(false);
        // 4401/4403: auth problems never fix themselves by retrying.
        if (stopped || e.code === 4401 || e.code === 4403) return;
        timer = setTimeout(connect, BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)]);
      };
    };
    connect();

    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [city, orderId]);

  return { connected };
}
