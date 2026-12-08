import {
  ContractEventTypes,
  EventFactory,
  eventValidator,
  SchemaValidationError,
} from '../index.js';

describe('Saga Contracts Tests (R3, R4, R5, R6)', () => {
  beforeAll(() => {
    eventValidator.init();
  });

  test('registers all R3/R4/R5/R6 events and commands, and excludes InventoryExpired (R6)', () => {
    const expectedV1 = [
      'OrderPendingReservation',
      'OrderCancelled',
      'OrderFailed',
      'OrderStatusChanged',
      'ReserveInventoryCommand',
      'ReleaseInventoryCommand',
      'ConfirmInventoryCommand',
      'InventoryReserved',
      'InventoryReservationFailed',
      'ReservationFailed',
      'InventoryReleased',
      'PaymentRequested',
      'PaymentAuthorized',
      'PaymentCompleted',
      'PaymentFailed',
      'PaymentRefunded',
      'RefundPaymentCommand',
    ];

    for (const eventType of expectedV1) {
      expect(eventValidator.hasSchema(eventType, 'v1')).toBe(true);
    }

    expect(eventValidator.hasSchema('InventoryExpired', 'v1')).toBe(false);
    expect('INVENTORY_EXPIRED' in ContractEventTypes).toBe(false);
    expect(eventValidator.getRegisteredEvents()).toContain('InventoryReleased:v1');
    expect(eventValidator.getRegisteredEvents()).not.toContain('InventoryExpired:v1');
  });

  test('validates R3/R5/R6 commands and events with v2_update payloads', () => {
    const validCases = [
      [
        ContractEventTypes.RESERVE_INVENTORY_COMMAND,
        'Order',
        'ord-1',
        { orderId: 'ord-1', items: [{ sku: 'A', qty: 1 }] },
      ],
      [
        ContractEventTypes.RELEASE_INVENTORY_COMMAND,
        'Order',
        'ord-1',
        { orderId: 'ord-1', reason: 'CANCELLED' },
      ],
      [ContractEventTypes.CONFIRM_INVENTORY_COMMAND, 'Order', 'ord-1', { orderId: 'ord-1' }],
      [
        ContractEventTypes.REFUND_PAYMENT_COMMAND,
        'Order',
        'ord-1',
        { orderId: 'ord-1', reason: 'CANCELLED', amount: 50000 },
      ],
      [
        ContractEventTypes.PAYMENT_REQUESTED,
        'Order',
        'ord-1',
        { orderId: 'ord-1', amountVnd: 50000, paymentMethod: 'CARD' },
      ],
      [
        ContractEventTypes.PAYMENT_AUTHORIZED,
        'Payment',
        'ord-1',
        { orderId: 'ord-1', paymentId: 'pay-1' },
      ],
      [
        ContractEventTypes.PAYMENT_REFUNDED,
        'Payment',
        'ord-1',
        { orderId: 'ord-1', reason: 'ORDER_CANCELLED' },
      ],
      [
        ContractEventTypes.RESERVATION_FAILED,
        'Inventory',
        'ord-1',
        { orderId: 'ord-1', reason: 'OUT_OF_STOCK' },
      ],
      [
        ContractEventTypes.INVENTORY_RELEASED,
        'Inventory',
        'ord-1',
        { orderId: 'ord-1', reason: 'COMPENSATED' },
      ],
      [
        ContractEventTypes.INVENTORY_RESERVED,
        'Order',
        'ord-1',
        { orderId: 'ord-1', reservationId: 'res-1', status: 'RESERVED' },
      ],
      [
        ContractEventTypes.INVENTORY_RESERVATION_FAILED,
        'Order',
        'ord-1',
        { orderId: 'ord-1', reason: 'INSUFFICIENT_STOCK' },
      ],
      [
        ContractEventTypes.PAYMENT_FAILED,
        'Payment',
        'ord-1',
        { orderId: 'ord-1', reason: 'CARD_DECLINED' },
      ],
      [
        ContractEventTypes.ORDER_STATUS_CHANGED,
        'Order',
        'ord-1',
        { orderId: 'ord-1', fromState: 'CREATED', toState: 'SEARCHING_DRIVER' },
      ],
    ];

    for (const [eventType, aggregateType, aggregateId, payload] of validCases) {
      const event = EventFactory.create(eventType, aggregateType, aggregateId, payload);
      expect(eventValidator.validate(event)).toBe(true);
    }
  });

  test('preserves legacy FoodieGo InventoryReserved and PaymentFailed payloads', () => {
    const legacyInventoryReserved = EventFactory.create('InventoryReserved', 'Inventory', 'inv-1', {
      reservationId: 'res-legacy-1',
      restaurantId: 'rest-1',
      expiresAt: '2026-12-05T03:00:00Z',
    });
    expect(eventValidator.validate(legacyInventoryReserved)).toBe(true);

    const legacyPaymentFailed = EventFactory.create('PaymentFailed', 'Payment', 'pay-1', {
      provider: 'STRIPE',
      reason: 'CARD_DECLINED',
      errorCode: 'card_declined',
    });
    expect(eventValidator.validate(legacyPaymentFailed)).toBe(true);
  });

  test('rejects invalid payloads missing required fields', () => {
    const missingOrderId = EventFactory.create('ReleaseInventoryCommand', 'Order', 'ord-1', {
      reason: 'missing orderId',
    });
    expect(() => eventValidator.validate(missingOrderId)).toThrow(SchemaValidationError);

    const missingReason = EventFactory.create('ReservationFailed', 'Inventory', 'ord-1', {
      orderId: 'ord-1',
    });
    expect(() => eventValidator.validate(missingReason)).toThrow(SchemaValidationError);

    const missingPaymentOrder = EventFactory.create('RefundPaymentCommand', 'Order', 'ord-1', {
      reason: 'no orderId',
    });
    expect(() => eventValidator.validate(missingPaymentOrder)).toThrow(SchemaValidationError);
  });

  test('CR-05: rejects null, undefined, and non-object inputs with SchemaValidationError', () => {
    expect(() => eventValidator.validate(null)).toThrow(SchemaValidationError);
    expect(() => eventValidator.validate(undefined)).toThrow(SchemaValidationError);
    expect(() => eventValidator.validate([])).toThrow(SchemaValidationError);
    expect(() => eventValidator.validate('invalid')).toThrow(SchemaValidationError);
  });
});
