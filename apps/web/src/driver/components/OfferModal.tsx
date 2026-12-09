import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from '@foodiego/ui';
import { toast } from 'sonner';
import { acceptOffer, currentOffer, declineOffer } from '../../shared/services/live.api';
import { useRealtime } from '../../shared/realtime/useRealtime';
import type { DispatchOffer, RealtimeMessage } from '../../shared/realtime/types';

const vnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')}đ`;

export function OfferModal() {
  const navigate = useNavigate();
  const [offer, setOffer] = useState<DispatchOffer | null>(null);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);

  // A pending offer survives a page reload.
  useEffect(() => {
    currentOffer().then((r) => { if (r?.data) setOffer(r.data as DispatchOffer); }).catch(() => {});
  }, []);

  const onMessage = useCallback((m: RealtimeMessage) => {
    if (m.type === 'DispatchOffer') setOffer(m);
    else if (m.type === 'OfferRevoked') setOffer((o) => (o?.orderId === m.orderId ? null : o));
  }, []);
  useRealtime({ onMessage });

  useEffect(() => {
    if (!offer) return;
    const tick = () => {
      const s = Math.ceil((offer.expiresAtMs - Date.now()) / 1000);
      if (s <= 0) setOffer(null);
      else setLeft(s);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [offer]);

  if (!offer) return null;

  const act = async (accept: boolean) => {
    setBusy(true);
    try {
      if (accept) { await acceptOffer(offer.orderId); navigate('/driver/active'); }
      else await declineOffer(offer.orderId);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Lời mời không còn hiệu lực');
    } finally {
      setBusy(false);
      setOffer(null);
    }
  };

  return (
    <Dialog open>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{offer.serviceType === 'RIDE' ? 'Chuyến xe ôm mới' : 'Đơn giao đồ ăn mới'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-1 text-sm">
          {offer.restaurantName && <p>Quán: {offer.restaurantName}</p>}
          <p>Quãng đường: {(offer.distanceM / 1000).toFixed(1)} km</p>
          <p>Thu nhập: {vnd(offer.fareVnd)}</p>
          <p>Thu tiền mặt: {vnd(offer.cashToCollectVnd)}</p>
          <p data-testid="offer-countdown" className="text-lg font-bold">Còn {left} giây</p>
        </div>
        <div className="flex gap-2">
          <Button disabled={busy} onClick={() => act(true)}>Nhận</Button>
          <Button disabled={busy} variant="outline" onClick={() => act(false)}>Từ chối</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
