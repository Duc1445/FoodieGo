export * from './src/errors.js';
export * from './src/publishing/EventFactory.js';
export * from './src/publishing/EventValidator.js';
export * from './src/publishing/EventPublisher.js';

export const ContractEventTypes = Object.freeze({
  ORDER_PENDING_RESERVATION: 'OrderPendingReservation',
  ORDER_CANCELLED: 'OrderCancelled',
  ORDER_FAILED: 'OrderFailed',
  ORDER_STATUS_CHANGED: 'OrderStatusChanged',
  RESERVE_INVENTORY_COMMAND: 'ReserveInventoryCommand',
  RELEASE_INVENTORY_COMMAND: 'ReleaseInventoryCommand',
  CONFIRM_INVENTORY_COMMAND: 'ConfirmInventoryCommand',
  INVENTORY_RESERVED: 'InventoryReserved',
  INVENTORY_RESERVATION_FAILED: 'InventoryReservationFailed',
  RESERVATION_FAILED: 'ReservationFailed',
  INVENTORY_RELEASED: 'InventoryReleased',
  PAYMENT_REQUESTED: 'PaymentRequested',
  PAYMENT_AUTHORIZED: 'PaymentAuthorized',
  PAYMENT_COMPLETED: 'PaymentCompleted',
  PAYMENT_FAILED: 'PaymentFailed',
  PAYMENT_REFUNDED: 'PaymentRefunded',
  REFUND_PAYMENT_COMMAND: 'RefundPaymentCommand',
  CASH_COLLECTED: 'CashCollected',
});
