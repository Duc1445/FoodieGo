import { useState } from 'react';
import { Button } from '@foodiego/ui';
import { toast } from 'sonner';
import { demo, type DemoAction } from '../../shared/services/live.api';

export function DemoControls({ city }: { city: string }) {
  const [bots, setBots] = useState(100);
  const run = async (action: DemoAction, data: Record<string, unknown>, ok: string) => {
    try { await demo(action, data); toast.success(ok); }
    catch (e: any) { toast.error(e?.response?.data?.message || 'Lệnh demo thất bại'); }
  };
  return (
    <div className="space-y-2 rounded-lg border bg-white p-4">
      <p className="font-semibold">Điều khiển demo</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => run('kill-dispatcher', { instance: 'dispatch-1' }, 'Đã tắt dispatch-1')}>Tắt dispatch-1</Button>
        <Button variant="outline" onClick={() => run('kill-dispatcher', { instance: 'dispatch-2' }, 'Đã tắt dispatch-2')}>Tắt dispatch-2</Button>
        <Button variant="outline" onClick={() => run('dead-zone', { city, count: 20, seconds: 45 }, 'Đã tạo vùng mất sóng')}>Vùng mất sóng</Button>
        <Button variant="outline" onClick={() => run('burst', { city, count: 20 }, 'Đã bắn đơn')}>Bắn 20 đơn</Button>
        <Button variant="outline" onClick={() => run('peak', { city }, 'Đã bật giờ cao điểm')}>Giờ cao điểm</Button>
        <Button variant="outline" onClick={() => run('peak-end', { city }, 'Đã hết cao điểm')}>Hết cao điểm</Button>
        <Button variant="outline" onClick={() => run('city', { id: 'hue', enabled: true }, 'Đã bật Huế')}>Bật Huế</Button>
      </div>
      <div className="flex items-center gap-2">
        <input type="number" min={0} className="w-24 rounded border px-2 py-1" value={bots} onChange={(e) => setBots(Number(e.target.value))} aria-label="Số bot" />
        <Button variant="outline" onClick={() => run('bots', { city, count: bots }, 'Đã đổi số bot')}>Đặt số bot</Button>
      </div>
    </div>
  );
}
