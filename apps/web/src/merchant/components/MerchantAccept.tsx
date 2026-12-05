import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@foodiego/ui';
import { OrderAPI } from '../../shared/services/order.api';
import { canMerchantAccept } from '../../shared/order-status';

type Props = { orderId: string; status: string; merchantAcceptedAt?: string | null; paymentStatus?: string | null };

export function MerchantAccept({ orderId, status, merchantAcceptedAt, paymentStatus }: Props) {
  const queryClient = useQueryClient();
  const onSuccess = () => {
    queryClient.invalidateQueries({ queryKey: ['merchant-order', orderId] });
    queryClient.invalidateQueries({ queryKey: ['merchantOrders'] });
  };
  const accept = useMutation({ mutationFn: () => OrderAPI.merchantAccept(orderId), onSuccess });
  const reject = useMutation({ mutationFn: () => OrderAPI.merchantReject(orderId), onSuccess });

  if (merchantAcceptedAt || accept.isSuccess) {
    return <span data-testid="merchant-accepted-note" className="text-sm text-green-700">Nhà hàng đã nhận đơn</span>;
  }
  if (!canMerchantAccept(status, merchantAcceptedAt, paymentStatus)) return null;
  const busy = accept.isPending || reject.isPending;
  const err = (accept.error || reject.error) as any;
  return (
    <>
      <Button data-testid="merchant-accept" size="sm" disabled={busy} onClick={() => accept.mutate()}>
        Nhận đơn
      </Button>
      <Button data-testid="merchant-reject" size="sm" variant="outline" disabled={busy} onClick={() => reject.mutate()}>
        Từ chối
      </Button>
      {err && <span role="alert" className="text-sm text-red-600">{err.response?.data?.message || 'Thao tác thất bại'}</span>}
    </>
  );
}
