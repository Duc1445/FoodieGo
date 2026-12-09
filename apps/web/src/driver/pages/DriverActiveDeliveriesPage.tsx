import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Package } from 'lucide-react';
import { Button } from '@foodiego/ui';
import { toast } from 'sonner';
import { EmptyState } from '../../shared/components/EmptyState';
import { LiveMap } from '../../shared/components/LiveMap';
import { OrderAPI } from '../../shared/services/order.api';
import { driverStatus, getMyLocation } from '../../shared/services/live.api';

const LABELS = {
  FOOD: { PICKED_UP: 'Đã lấy hàng', DELIVERED: 'Đã giao' },
  RIDE: { PICKED_UP: 'Đã đón khách', DELIVERED: 'Đã trả khách' },
} as const;

// Current trip = the order recorded on the driver's live hash (gf:drv.orderId).
export function DriverActiveDeliveriesPage() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const { data: me } = useQuery({ queryKey: ['driver-me-loc'], queryFn: getMyLocation, refetchInterval: 5000 });
  const orderId = me?.orderId || undefined;
  const { data: order } = useQuery({
    queryKey: ['driver-trip', orderId],
    queryFn: () => OrderAPI.getOrderDetail(orderId!),
    enabled: !!orderId,
    refetchInterval: 5000,
  });

  if (!orderId || !order) {
    return (
      <div className="mx-auto max-w-4xl rounded-lg border bg-card">
        <EmptyState icon={Package} title="Chưa có chuyến nào" description="Bật trực tuyến và chờ lời mời từ hệ thống." />
      </div>
    );
  }

  const kind = order.serviceType ?? 'FOOD';
  const labels = LABELS[kind];
  const picked = order.status === 'PICKED_UP';
  const next = picked ? 'DELIVERED' : order.status === 'ASSIGNED' ? 'PICKED_UP' : null;
  const cash = order.paymentMethod === 'cash' ? order.total : 0;
  const me2 = me?.lat ? { id: 'me', lat: Number(me.lat), lng: Number(me.lng), kind: 'me' as const } : null;
  const target = picked ? order.dropoff : order.pickup;

  const act = async (status: 'PICKED_UP' | 'DELIVERED') => {
    setBusy(true);
    try {
      await driverStatus(order.id, status);
      qc.invalidateQueries({ queryKey: ['driver-trip', orderId] });
      qc.invalidateQueries({ queryKey: ['driver-me-loc'] });
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Không cập nhật được trạng thái');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-2xl font-bold">Chuyến #{order.id.slice(0, 8)} ({kind === 'RIDE' ? 'Xe ôm' : 'Đồ ăn'})</h1>
      {target && (
        <LiveMap
          center={[target.lat, target.lng]}
          height={320}
          markers={[
            ...(order.pickup ? [{ id: 'pickup', ...order.pickup, kind: 'pickup' as const }] : []),
            ...(order.dropoff ? [{ id: 'dropoff', ...order.dropoff, kind: 'dropoff' as const }] : []),
            ...(me2 ? [me2] : []),
          ]}
        />
      )}
      <p className="text-lg font-semibold">Thu tiền mặt: {Math.round(cash).toLocaleString('vi-VN')}đ</p>
      <div className="flex gap-2">
        {next && (
          <Button data-testid={picked ? 'driver-deliver-button' : 'driver-pickup-button'} disabled={busy} onClick={() => act(next)}>
            {labels[next]}
          </Button>
        )}
        <Link to={`/driver/orders/${order.id}`}><Button variant="outline">Chi tiết</Button></Link>
      </div>
    </div>
  );
}
