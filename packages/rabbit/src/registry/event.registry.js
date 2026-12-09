/**
 * Global Event Registry for FoodieGo.
 * Acts as the Single Source of Truth for all Domain Events.
 * Helps with Versioning, Schema Validation, and Code Generation mapping.
 */

export const EventTypes = {
  // Order Domain
  ORDER_CREATED: 'OrderCreated',
  ORDER_PENDING_RESERVATION: 'OrderPendingReservation',
  ORDER_CONFIRMED: 'OrderConfirmed',
  ORDER_CANCELLED: 'OrderCancelled',
  ORDER_FAILED: 'OrderFailed',
  ORDER_STATUS_CHANGED: 'OrderStatusChanged',

  // Cart Domain
  CART_CREATED: 'CartCreated',
  ITEM_ADDED_TO_CART: 'ItemAddedToCart',
  ITEM_REMOVED_FROM_CART: 'ItemRemovedFromCart',
  CART_CHECKED_OUT: 'CartCheckedOut',

  // Restaurant/Menu Domain
  RESTAURANT_UPDATED: 'RestaurantUpdated',
  RESTAURANT_ACCEPTED: 'RestaurantAccepted',
  RESTAURANT_REJECTED: 'RestaurantRejected',
  MENU_UPDATED: 'MenuUpdated',

  // Inventory Domain
  INVENTORY_RESERVED: 'InventoryReserved',
  INVENTORY_RESERVATION_FAILED: 'InventoryReservationFailed',
  RESERVATION_FAILED: 'ReservationFailed',
  INVENTORY_RELEASED: 'InventoryReleased',
  RESERVE_INVENTORY_COMMAND: 'ReserveInventoryCommand',
  RELEASE_INVENTORY_COMMAND: 'ReleaseInventoryCommand',
  CONFIRM_INVENTORY_COMMAND: 'ConfirmInventoryCommand',

  // Payment Domain
  PAYMENT_REQUESTED: 'PaymentRequested',
  PAYMENT_AUTHORIZED: 'PaymentAuthorized',
  PAYMENT_CAPTURED: 'PaymentCaptured',
  PAYMENT_COMPLETED: 'PaymentCompleted',
  PAYMENT_FAILED: 'PaymentFailed',
  PAYMENT_REFUND_REQUESTED: 'PaymentRefundRequested',
  PAYMENT_REFUNDED: 'PaymentRefunded',
  PAYMENT_EXPIRED: 'PaymentExpired',
  REFUND_PAYMENT_COMMAND: 'RefundPaymentCommand',
  CASH_COLLECTED: 'CashCollected',
};

const EXPLICIT_TOPIC_MAP = {
  [EventTypes.RELEASE_INVENTORY_COMMAND]: 'foodiego.inventory.events',
  [EventTypes.RESERVE_INVENTORY_COMMAND]: 'foodiego.inventory.events',
  [EventTypes.CONFIRM_INVENTORY_COMMAND]: 'foodiego.inventory.events',
  [EventTypes.RESERVATION_FAILED]: 'foodiego.inventory.events',
  [EventTypes.INVENTORY_RESERVED]: 'foodiego.inventory.events',
  [EventTypes.INVENTORY_RESERVATION_FAILED]: 'foodiego.inventory.events',
  [EventTypes.INVENTORY_RELEASED]: 'foodiego.inventory.events',

  [EventTypes.REFUND_PAYMENT_COMMAND]: 'foodiego.payment.events',
  [EventTypes.PAYMENT_REQUESTED]: 'foodiego.payment.events',
  [EventTypes.PAYMENT_AUTHORIZED]: 'foodiego.payment.events',
  [EventTypes.PAYMENT_CAPTURED]: 'foodiego.payment.events',
  [EventTypes.PAYMENT_COMPLETED]: 'foodiego.payment.events',
  [EventTypes.PAYMENT_FAILED]: 'foodiego.payment.events',
  [EventTypes.PAYMENT_REFUND_REQUESTED]: 'foodiego.payment.events',
  [EventTypes.PAYMENT_REFUNDED]: 'foodiego.payment.events',
  [EventTypes.PAYMENT_EXPIRED]: 'foodiego.payment.events',
  [EventTypes.CASH_COLLECTED]: 'foodiego.payment.events',

  [EventTypes.ORDER_STATUS_CHANGED]: 'foodiego.orders.events',
};

export class EventRegistry {
  static isValidEvent(eventType) {
    return Object.values(EventTypes).includes(eventType);
  }

  static getTopicFor(eventType) {
    if (!this.isValidEvent(eventType)) {
      throw new Error(`Unknown event type: ${eventType}`);
    }

    if (Object.prototype.hasOwnProperty.call(EXPLICIT_TOPIC_MAP, eventType)) {
      return EXPLICIT_TOPIC_MAP[eventType];
    }

    const prefix = eventType.startsWith('Order')
      ? 'orders'
      : eventType.startsWith('Cart') || eventType.startsWith('Item')
        ? 'cart'
        : eventType.startsWith('Restaurant') || eventType.startsWith('Menu')
          ? 'restaurant'
          : eventType.startsWith('Inventory')
            ? 'inventory'
            : eventType.startsWith('Payment')
              ? 'payment'
              : 'general';
    return `foodiego.${prefix}.events`;
  }
}
