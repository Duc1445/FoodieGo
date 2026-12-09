import { useCallback, useEffect, useState } from 'react';
import { Button } from '@foodiego/ui';
import { toast } from 'sonner';
import { LiveMap } from '../../shared/components/LiveMap';
import { useRealtime } from '../../shared/realtime/useRealtime';
import type { RealtimeMessage } from '../../shared/realtime/types';
import { adminResolve, liveCities, liveSnapshot, type LiveCity, type LiveSnapshot } from '../../shared/services/live.api';
import { DemoControls } from '../components/DemoControls';

type Driver = LiveSnapshot['drivers'][number];
type Searching = LiveSnapshot['searching'][number];

export function LiveMapPage() {
  const [cities, setCities] = useState<LiveCity[]>([]);
  const [city, setCity] = useState('');
  const [drivers, setDrivers] = useState<Record<string, Driver>>({});
  const [searching, setSearching] = useState<Record<string, Searching>>({});
  const [surge, setSurge] = useState(1);
  const [dispatchers, setDispatchers] = useState<Record<string, boolean>>({});
  const [stuck, setStuck] = useState<string[]>([]);

  useEffect(() => {
    liveCities().then((c) => { setCities(c); setCity((cur) => cur || (c.find((x) => x.enabled) ?? c[0])?.id || ''); }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!city) return;
    liveSnapshot(city).then((s) => {
      setDrivers(Object.fromEntries(s.drivers.map((d) => [d.id, d])));
      setSearching(Object.fromEntries(s.searching.map((o) => [o.orderId, o])));
      setSurge(s.surge);
      setDispatchers(s.dispatchers);
      setStuck(s.stuck);
    }).catch(() => {});
  }, [city]);

  const onMessage = useCallback((m: RealtimeMessage) => {
    switch (m.type) {
      case 'LocationUpdated':
        setDrivers((d) => ({ ...d, [m.driverId]: { id: m.driverId, lat: m.lat, lng: m.lng, status: m.status, lost: false } }));
        break;
      case 'DriverConnectionLost':
        setDrivers((d) => (d[m.driverId] ? { ...d, [m.driverId]: { ...d[m.driverId], lost: true } } : d));
        break;
      case 'SurgeUpdated': setSurge(m.multiplier); break;
      case 'DispatcherStatus': setDispatchers(m.instances); break;
      case 'OrderStuck': setStuck((s) => (s.includes(m.orderId) ? s : [...s, m.orderId])); break;
      case 'OrderStatusChanged':
        setSearching((s) => {
          const { [m.orderId]: _drop, ...rest } = s;
          return m.to === 'SEARCHING_DRIVER'
            ? { ...rest, [m.orderId]: { orderId: m.orderId, lat: m.pickup.lat, lng: m.pickup.lng, serviceType: m.serviceType } }
            : rest;
        });
        break;
    }
  }, []);
  useRealtime({ city: city || undefined, onMessage });

  const resolve = async (orderId: string, action: 'DELIVERED' | 'CANCELLED') => {
    const reason = action === 'CANCELLED' ? window.prompt('Lý do hủy?') : 'Admin đánh dấu đã giao';
    if (!reason) return;
    try {
      await adminResolve(orderId, action, reason);
      setStuck((s) => s.filter((x) => x !== orderId));
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Không xử lý được đơn');
    }
  };

  const center = cities.find((c) => c.id === city)?.center;
  const c: [number, number] = center ? (Array.isArray(center) ? center : [center.lat, center.lng]) : [16.0544, 108.2022];
  const list = Object.values(drivers);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-white p-3 text-sm">
        <select aria-label="Thành phố" className="rounded border px-2 py-1" value={city} onChange={(e) => setCity(e.target.value)}>
          {cities.map((x) => <option key={x.id} value={x.id}>{x.name}{x.enabled ? '' : ' (tắt)'}</option>)}
        </select>
        <span>Tài xế: {list.length}</span>
        <span>Đang tìm tài xế: {Object.keys(searching).length}</span>
        <span data-testid="surge">Tăng giá: x{surge.toFixed(2)}</span>
        {['dispatch-1', 'dispatch-2'].map((k) => (
          <span key={k} className={dispatchers[k] ? 'text-green-600' : 'text-red-600'}>{k}: {dispatchers[k] ? 'sống' : 'chết'}</span>
        ))}
      </div>
      <LiveMap
        center={c}
        height={520}
        drivers={list.map((d) => ({ id: d.id, lat: d.lat, lng: d.lng, status: d.lost ? 'LOST' : (d.status as 'AVAILABLE' | 'BUSY' | 'OFFLINE') }))}
        markers={Object.values(searching).map((o) => ({ id: o.orderId, lat: o.lat, lng: o.lng, kind: 'searching' as const }))}
      />
      {stuck.length > 0 && (
        <div className="space-y-2 rounded-lg border border-red-300 bg-red-50 p-3">
          <p className="font-semibold text-red-700">Đơn bị kẹt</p>
          {stuck.map((id) => (
            <div key={id} className="flex items-center gap-2 text-sm">
              <span>#{id.slice(0, 8)}</span>
              <Button size="sm" onClick={() => resolve(id, 'DELIVERED')}>Đánh dấu đã giao</Button>
              <Button size="sm" variant="outline" onClick={() => resolve(id, 'CANCELLED')}>Hủy kèm lý do</Button>
            </div>
          ))}
        </div>
      )}
      {import.meta.env.VITE_DEMO_MODE === 'true' && city && <DemoControls city={city} />}
    </div>
  );
}
