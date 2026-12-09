import { OrderStatus } from '@foodiego/platform-sdk/src/order-status';

export const ORDER_STATUS_COLORS: Record<string, string> = {
  [OrderStatus.CREATED]: 'bg-yellow-500 hover:bg-yellow-600',
  [OrderStatus.SEARCHING_DRIVER]: 'bg-orange-500 hover:bg-orange-600',
  [OrderStatus.ASSIGNED]: 'bg-blue-500 hover:bg-blue-600',
  [OrderStatus.PICKED_UP]: 'bg-purple-500 hover:bg-purple-600',
  [OrderStatus.DELIVERED]: 'bg-green-500 hover:bg-green-600',
  [OrderStatus.CANCELLED]: 'bg-red-500 hover:bg-red-600',
  [OrderStatus.FAILED]: 'bg-red-700 hover:bg-red-800',
};

export const getStatusColor = (status: string): string =>
  ORDER_STATUS_COLORS[status] ?? 'bg-gray-500 hover:bg-gray-600';

export const isTerminalStatus = (status: string): boolean =>
  status === OrderStatus.DELIVERED || status === OrderStatus.CANCELLED || status === OrderStatus.FAILED;

const PAYMENT_OK = ['AUTHORIZED', 'COD', 'COD_PENDING', 'CAPTURED', 'PAID'];

/** Merchant decides only on CREATED orders that are paid/authorized (or COD). Unknown paymentStatus is treated as OK. */
export const canMerchantAccept = (status: string, merchantAcceptedAt?: string | null, paymentStatus?: string | null): boolean =>
  !merchantAcceptedAt && status === OrderStatus.CREATED && (!paymentStatus || PAYMENT_OK.includes(paymentStatus.toUpperCase()));

/** Food: only while CREATED and before the restaurant accepts. Rides: while searching or once a driver is assigned. */
export const canCustomerCancel = (status: string, merchantAcceptedAt?: string | null, serviceType?: string | null): boolean =>
  serviceType === 'RIDE'
    ? status === OrderStatus.SEARCHING_DRIVER || status === OrderStatus.ASSIGNED
    : status === OrderStatus.CREATED && !merchantAcceptedAt;

/** Customer-facing (Vietnamese) status label. */
export function customerStatusLabel(status: string, paymentStatus?: string | null, serviceType?: string | null): string {
  if (serviceType === 'RIDE') {
    switch (status) {
      case OrderStatus.SEARCHING_DRIVER: return 'Đang tìm tài xế';
      case OrderStatus.ASSIGNED: return 'Tài xế đang tới';
      case OrderStatus.PICKED_UP: return 'Đang chở bạn';
      case OrderStatus.DELIVERED: return 'Đã tới nơi';
    }
  }
  switch (status) {
    case OrderStatus.CREATED:
      return paymentStatus && !PAYMENT_OK.includes(paymentStatus.toUpperCase()) ? 'Đang thanh toán' : 'Chờ nhà hàng xác nhận';
    case OrderStatus.SEARCHING_DRIVER: return 'Nhà hàng đã nhận – đang tìm tài xế';
    case OrderStatus.ASSIGNED: return 'Tài xế đã nhận đơn';
    case OrderStatus.PICKED_UP: return 'Đang giao hàng';
    case OrderStatus.DELIVERED: return 'Đã giao';
    case OrderStatus.CANCELLED: return 'Đã hủy';
    case OrderStatus.FAILED: return 'Thất bại';
    default: return status;
  }
}

/** Next driver action for an order status (ASSIGNED -> PICKED_UP -> DELIVERED). */
export const nextDriverStatus = (status: string): 'picked_up' | 'delivered' | null =>
  status === OrderStatus.ASSIGNED ? 'picked_up' : status === OrderStatus.PICKED_UP ? 'delivered' : null;
