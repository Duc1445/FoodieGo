import { useEffect } from 'react';
import { ping, type DriverPing } from '../../shared/services/live.api';

const MAX_QUEUE = 200;

// Sends the browser GPS every 3 s. A failed send is queued and replayed as one {pings:[...]} batch (oldest dropped past 200).
export function useDriverGps(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const queue: DriverPing[] = [];
    let busy = false;

    const send = async (p: DriverPing) => {
      queue.push(p);
      if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
      if (busy) return;
      busy = true;
      const batch = queue.slice();
      try {
        await ping(batch.length === 1 ? batch[0] : { pings: batch });
        queue.splice(0, batch.length);
      } catch {
        // keep queued; replayed on the next tick
      } finally {
        busy = false;
      }
    };

    const tick = () =>
      navigator.geolocation?.getCurrentPosition(
        (pos) =>
          void send({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            heading: pos.coords.heading ?? undefined,
            speedKmh: pos.coords.speed != null ? pos.coords.speed * 3.6 : undefined,
            recordedAtMs: Date.now(),
          }),
        () => {},
        { enableHighAccuracy: true, maximumAge: 2000 },
      );
    const id = setInterval(tick, 3000);
    return () => clearInterval(id);
  }, [enabled]);
}
