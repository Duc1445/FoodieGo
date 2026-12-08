import { EventRegistry, EventTypes } from '../src/registry/event.registry.js';

describe('@foodiego/rabbit EventRegistry & EventTypes (R3, R5, R6)', () => {
  test('exports R3/R5/R6 event types and removes InventoryExpired (R6)', () => {
    expect(EventTypes.RELEASE_INVENTORY_COMMAND).toBe('ReleaseInventoryCommand');
    expect(EventTypes.RESERVE_INVENTORY_COMMAND).toBe('ReserveInventoryCommand');
    expect(EventTypes.CONFIRM_INVENTORY_COMMAND).toBe('ConfirmInventoryCommand');
    expect(EventTypes.REFUND_PAYMENT_COMMAND).toBe('RefundPaymentCommand');
    expect(EventTypes.PAYMENT_REQUESTED).toBe('PaymentRequested');
    expect(EventTypes.PAYMENT_AUTHORIZED).toBe('PaymentAuthorized');
    expect(EventTypes.PAYMENT_FAILED).toBe('PaymentFailed');
    expect(EventTypes.PAYMENT_REFUNDED).toBe('PaymentRefunded');
    expect(EventTypes.INVENTORY_RESERVED).toBe('InventoryReserved');
    expect(EventTypes.RESERVATION_FAILED).toBe('ReservationFailed');
    expect(EventTypes.INVENTORY_RELEASED).toBe('InventoryReleased');
    expect(EventTypes.ORDER_STATUS_CHANGED).toBe('OrderStatusChanged');

    expect(EventTypes.INVENTORY_EXPIRED).toBeUndefined();
    expect(EventRegistry.isValidEvent('InventoryExpired')).toBe(false);
  });

  test('routes inventory commands and events to foodiego.inventory.events', () => {
    expect(EventRegistry.getTopicFor(EventTypes.RELEASE_INVENTORY_COMMAND)).toBe(
      'foodiego.inventory.events',
    );
    expect(EventRegistry.getTopicFor(EventTypes.RESERVE_INVENTORY_COMMAND)).toBe(
      'foodiego.inventory.events',
    );
    expect(EventRegistry.getTopicFor('ConfirmInventoryCommand')).toBe('foodiego.inventory.events');
    expect(EventRegistry.getTopicFor(EventTypes.RESERVATION_FAILED)).toBe(
      'foodiego.inventory.events',
    );
    expect(EventRegistry.getTopicFor(EventTypes.INVENTORY_RESERVED)).toBe(
      'foodiego.inventory.events',
    );
    expect(EventRegistry.getTopicFor(EventTypes.INVENTORY_RESERVATION_FAILED)).toBe(
      'foodiego.inventory.events',
    );
    expect(EventRegistry.getTopicFor(EventTypes.INVENTORY_RELEASED)).toBe(
      'foodiego.inventory.events',
    );
  });

  test('routes payment commands and events to foodiego.payment.events', () => {
    expect(EventRegistry.getTopicFor(EventTypes.REFUND_PAYMENT_COMMAND)).toBe(
      'foodiego.payment.events',
    );
    expect(EventRegistry.getTopicFor(EventTypes.PAYMENT_REQUESTED)).toBe('foodiego.payment.events');
    expect(EventRegistry.getTopicFor(EventTypes.PAYMENT_AUTHORIZED)).toBe(
      'foodiego.payment.events',
    );
    expect(EventRegistry.getTopicFor(EventTypes.PAYMENT_COMPLETED)).toBe('foodiego.payment.events');
    expect(EventRegistry.getTopicFor('PaymentCompleted')).toBe('foodiego.payment.events');
    expect(EventRegistry.getTopicFor(EventTypes.PAYMENT_FAILED)).toBe('foodiego.payment.events');
    expect(EventRegistry.getTopicFor(EventTypes.PAYMENT_REFUNDED)).toBe('foodiego.payment.events');
  });

  test('routes order events to foodiego.orders.events and throws on unknown event types', () => {
    expect(EventRegistry.getTopicFor(EventTypes.ORDER_CREATED)).toBe('foodiego.orders.events');
    expect(EventRegistry.getTopicFor(EventTypes.ORDER_STATUS_CHANGED)).toBe(
      'foodiego.orders.events',
    );
    expect(() => EventRegistry.getTopicFor('InventoryExpired')).toThrow(
      'Unknown event type: InventoryExpired',
    );
    expect(() => EventRegistry.getTopicFor('NonExistentEvent')).toThrow(
      'Unknown event type: NonExistentEvent',
    );
  });
});
