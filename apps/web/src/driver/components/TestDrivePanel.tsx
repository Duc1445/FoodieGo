import { useEffect, useRef, useState } from 'react';
import { Button } from '@foodiego/ui';
import { toast } from 'sonner';
import { LiveMap } from '../../shared/components/LiveMap';
import { getMyLocation, getRoute, ping } from '../../shared/services/live.api';

const STEP_M = 60; // 20 m/s, well under the server's 120 km/h cut-off
const M_PER_DEG = 111320;

type P = [number, number];
const dist = (a: P, b: P) =>
  Math.hypot((b[0] - a[0]) * M_PER_DEG, (b[1] - a[1]) * M_PER_DEG * Math.cos((a[0] * Math.PI) / 180));

// Moves `step` metres along the polyline; returns the new position and remaining polyline.
function advance(pos: P, rest: P[], step: number): { pos: P; rest: P[] } {
  let cur = pos;
  let left = step;
  let i = 0;
  while (i < rest.length) {
    const d = dist(cur, rest[i]);
    if (d > left) {
      const f = left / d;
      return { pos: [cur[0] + (rest[i][0] - cur[0]) * f, cur[1] + (rest[i][1] - cur[1]) * f], rest: rest.slice(i) };
    }
    left -= d;
    cur = rest[i++];
  }
  return { pos: cur, rest: [] };
}

export function TestDrivePanel({ onDrivingChange }: { onDrivingChange?: (v: boolean) => void }) {
  const [start, setStart] = useState<P | null>(null);
  const [route, setRoute] = useState<P[] | null>(null);
  const [driving, setDriving] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);

  useEffect(() => {
    getMyLocation().then((m) => { if (m?.lat) setStart([Number(m.lat), Number(m.lng)]); }).catch(() => {});
    return () => clearInterval(timer.current);
  }, []);

  useEffect(() => { onDrivingChange?.(driving); }, [driving, onDrivingChange]);

  if (import.meta.env.VITE_DEMO_MODE !== 'true') return null;

  const pick = async (a: any, b?: any) => {
    const to = typeof a === 'object' ? { lat: a.lat, lng: a.lng } : { lat: a, lng: b };
    if (!start) return toast.error('Chưa có vị trí hiện tại, hãy bật trực tuyến trước');
    try {
      const r = await getRoute({ lat: start[0], lng: start[1] }, to);
      setRoute(r.polyline);
    } catch {
      toast.error('Không tìm được đường đi');
    }
  };

  const go = () => {
    if (!route?.length) return;
    let pos = route[0];
    let rest = route.slice(1);
    setDriving(true);
    const send = () => {
      void ping({ lat: pos[0], lng: pos[1], recordedAtMs: Date.now() }).catch(() => {});
      if (!rest.length) return stop();
      ({ pos, rest } = advance(pos, rest, STEP_M));
    };
    const stop = () => { clearInterval(timer.current); setDriving(false); };
    clearInterval(timer.current);
    timer.current = setInterval(send, 3000);
  };

  return (
    <div className="space-y-3 rounded-lg border bg-white p-4">
      <p className="font-semibold">Lái thử (chế độ demo)</p>
      <p className="text-sm text-gray-500">Bấm lên bản đồ để chọn điểm đến, rồi bấm Bắt đầu.</p>
      <LiveMap
        center={start ?? [16.0544, 108.2022]}
        height={300}
        polyline={route ?? undefined}
        markers={start ? [{ id: 'me', lat: start[0], lng: start[1], kind: 'me' }] : []}
        onClick={pick as any}
      />
      <Button disabled={!route?.length || driving} onClick={go}>Bắt đầu lái thử</Button>
    </div>
  );
}
