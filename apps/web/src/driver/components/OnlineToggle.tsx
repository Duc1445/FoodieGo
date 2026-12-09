import { useEffect, useState } from 'react';
import { Button } from '@foodiego/ui';
import { toast } from 'sonner';
import { getMyLocation, goOffline, goOnline } from '../../shared/services/live.api';

export function OnlineToggle({ online, onChange }: { online: boolean; onChange: (v: boolean) => void }) {
  const [busy, setBusy] = useState(false);

  // Restore state after a reload.
  useEffect(() => {
    getMyLocation().then((me) => onChange(me?.online === '1')).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      if (online) await goOffline();
      else await goOnline();
      onChange(!online);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Không đổi được trạng thái');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center justify-between rounded-lg border bg-white p-4">
      <div>
        <p className="font-semibold">{online ? 'Đang trực tuyến' : 'Đang ngoại tuyến'}</p>
        <p className="text-sm text-gray-500">{online ? 'Vị trí GPS được gửi mỗi 3 giây.' : 'Bật để nhận chuyến.'}</p>
      </div>
      <Button data-testid="online-toggle" disabled={busy} variant={online ? 'outline' : 'default'} onClick={toggle}>
        {online ? 'Tắt trực tuyến' : 'Bật trực tuyến'}
      </Button>
    </div>
  );
}
