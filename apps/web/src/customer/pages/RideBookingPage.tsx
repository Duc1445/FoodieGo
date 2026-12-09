import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '@foodiego/ui';
import { toast } from 'sonner';
import { LiveMap } from '../../shared/components/LiveMap';
import { quoteRide, createRide, type RideQuote } from '../../shared/services/live.api';
import { useLocationStore } from '../../shared/stores/useLocationStore';
import { formatDong } from '../../shared/constants/pricing';
import type { LatLng } from '../../shared/realtime/types';

type Target = 'pickup' | 'dropoff';
type Hit = { display_name: string; lat: string; lon: string };

export const fmtKm = (m: number) => (m / 1000).toFixed(1).replace('.', ',');
export const fmtSurge = (x: number) => `⚡×${String(x).replace('.', ',')}`;

export function RideBookingPage() {
  const navigate = useNavigate();
  const { lat, lng } = useLocationStore();
  const [target, setTarget] = useState<Target>('pickup');
  const [points, setPoints] = useState<{ pickup?: LatLng; dropoff?: LatLng }>({});
  const [addr, setAddr] = useState<{ pickup?: string; dropoff?: string }>({});
  const [quote, setQuote] = useState<RideQuote | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);

  const { pickup, dropoff } = points;

  useEffect(() => {
    setQuote(null); setNotice(''); setError('');
    if (!pickup || !dropoff) return;
    let stale = false;
    quoteRide(pickup, dropoff)
      .then((r) => { if (!stale) setQuote(r); })
      .catch((e) => {
        if (stale) return;
        setError(e?.response?.data?.code === 'CITY_NOT_SERVED'
          ? 'Hai điểm phải nằm trong cùng một thành phố đang hoạt động.'
          : 'Không thể báo giá lúc này, vui lòng thử lại.');
      });
    return () => { stale = true; };
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (la: number, ln: number, label?: string) => {
    setPoints((p) => ({ ...p, [target]: { lat: la, lng: ln } }));
    setAddr((a) => ({ ...a, [target]: label }));
    if (target === 'pickup') setTarget('dropoff');
  };

  const search = async () => {
    if (!q.trim()) return;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=vn&q=${encodeURIComponent(q)}`);
      setHits(await r.json());
    } catch { setHits([]); }
  };

  const book = async () => {
    if (!quote || !pickup || !dropoff) return;
    setBusy(true); setError('');
    try {
      const res = await createRide({
        quoteId: quote.quoteId, pickup, dropoff,
        pickupAddress: addr.pickup, dropoffAddress: addr.dropoff, paymentMethod: 'cash',
      });
      const id = (res.data as { id?: string } | undefined)?.id;
      toast.success('Đã đặt xe, đang tìm tài xế...');
      navigate(id ? `/orders/${id}` : '/orders');
    } catch (e: any) {
      const data = e?.response?.data;
      if (e?.response?.status === 409 && data?.code === 'QUOTE_EXPIRED') {
        if (data.quote) setQuote(data.quote);
        setNotice('Giá đã thay đổi, vui lòng bấm Đặt xe lại.');
      } else {
        setError(data?.message || 'Không thể đặt xe, vui lòng thử lại.');
      }
    } finally { setBusy(false); }
  };

  const markers = [
    ...(pickup ? [{ id: 'pickup', ...pickup, kind: 'pickup' as const, label: 'Điểm đón' }] : []),
    ...(dropoff ? [{ id: 'dropoff', ...dropoff, kind: 'dropoff' as const, label: 'Điểm đến' }] : []),
  ];
  const center: [number, number] = pickup ? [pickup.lat, pickup.lng] : [lat, lng];

  return (
    <div className="container mx-auto p-4 max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold">Đặt xe</h1>
      <Card className="p-4 space-y-3">
        <div className="flex gap-2">
          {(['pickup', 'dropoff'] as const).map((t) => (
            <Button key={t} type="button" variant={target === t ? 'default' : 'outline'} onClick={() => setTarget(t)}>
              {t === 'pickup' ? 'Chọn điểm đón' : 'Chọn điểm đến'}
            </Button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }}
            placeholder={target === 'pickup' ? 'Tìm địa chỉ đón...' : 'Tìm địa chỉ đến...'}
            className="flex-1 p-2 border rounded text-black bg-white"
          />
          <Button type="button" variant="outline" onClick={search}>Tìm</Button>
        </div>
        {hits.length > 0 && (
          <ul className="border rounded divide-y text-sm">
            {hits.map((h) => (
              <li key={`${h.lat},${h.lon}`}>
                <button type="button" className="w-full text-left p-2 hover:bg-muted"
                  onClick={() => { pick(Number(h.lat), Number(h.lon), h.display_name); setHits([]); }}>
                  {h.display_name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-muted-foreground">
          Bấm lên bản đồ để chọn {target === 'pickup' ? 'điểm đón' : 'điểm đến'}.
        </p>
        <LiveMap center={center} markers={markers} polyline={quote?.polyline} onClick={(la, ln) => pick(la, ln)} height={380} />
      </Card>

      {error && <div role="alert" className="text-sm rounded border border-red-300 bg-red-50 text-red-700 p-2">{error}</div>}
      {notice && <div role="status" data-testid="quote-expired" className="text-sm rounded border border-yellow-300 bg-yellow-50 text-yellow-800 p-2">{notice}</div>}

      {quote && (
        <Card className="p-4 flex items-center justify-between gap-4">
          <div>
            <div data-testid="ride-quote" className="text-lg font-semibold">
              {fmtKm(quote.distanceM)} km · {formatDong(quote.fareVnd)}
            </div>
            {quote.surgeMultiplier > 1 && (
              <span data-testid="surge-badge" className="inline-block mt-1 text-xs font-bold rounded bg-orange-100 text-orange-700 px-2 py-0.5">
                {fmtSurge(quote.surgeMultiplier)}
              </span>
            )}
            <div className="text-sm text-muted-foreground mt-1">Thanh toán: tiền mặt</div>
          </div>
          <Button onClick={book} disabled={busy}>{busy ? 'Đang đặt...' : 'Đặt xe'}</Button>
        </Card>
      )}
    </div>
  );
}
