import { jest } from '@jest/globals';

// ---- in-memory stand-ins for the persistence layer ------------------------------------------
const orders = new Map();
const deliveries = [];

jest.unstable_mockModule('../config/database.js', () => ({
  default: { connect: jest.fn(), query: jest.fn(), on: jest.fn() },
}));

jest.unstable_mockModule('../modules/order/repositories/order.repository.js', () => ({
  OrderRepository: class {
    async findByIdForUpdate(_trx, id) {
      const o = orders.get(id);
      return o ? { ...o } : null;
    }
    async setFact(_trx, id, column, value) {
      orders.get(id)[column] = value;
    }
    async markMerchantAccepted(_trx, id) {
      orders.get(id).merchant_accepted_at ||= new Date().toISOString();
    }
    async findOrderDetailById() {
      return null;
    }
  },
}));

jest.unstable_mockModule('../modules/checkout/repositories/checkout.repository.js', () => ({
  CheckoutRepository: class {
    async updateOrderStatus(id, status) {
      orders.get(id).status = status;
    }
  },
}));

jest.unstable_mockModule('../modules/delivery/repositories/delivery.repository.js', () => ({
  create: async (orderId) => {
    if (!deliveries.includes(orderId)) deliveries.push(orderId);
  },
}));

const pool = (await import('../config/database.js')).default;
const { OrderService } = await import('../modules/order/services/order.service.js');

const ORDER = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
let n = 0;
const ev = (eventType, extra = {}) => ({
  eventId: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  eventType,
  aggregateId: ORDER,
  payload: { orderId: ORDER, ...extra },
});

function makeTrx() {
  const emitted = [];
  const trx = {
    emitted,
    query: jest.fn(async (sql, params) => {
      if (/INSERT INTO outbox_events/.test(sql)) {
        emitted.push({ type: params[0], payload: JSON.parse(params[4]) });
      }
      if (/DELETE FROM delivery/.test(sql)) {
        const i = deliveries.indexOf(params[0]);
        if (i >= 0) deliveries.splice(i, 1);
      }
      if (/SELECT user_id FROM orders/.test(sql))
        return { rows: [{ user_id: orders.get(params[0]).user_id }] };
      return { rows: [] };
    }),
  };
  return trx;
}
const makeClient = () => {
  const t = makeTrx();
  return { ...t, release: jest.fn() };
};
const types = (trx) => trx.emitted.map((e) => e.type);
const seed = (over = {}) =>
  orders.set(ORDER, {
    id: ORDER,
    user_id: USER,
    status: 'CREATED',
    total: '75000.00',
    payment_method: 'CARD',
    payment_status: 'PENDING',
    inventory_status: 'PENDING',
    ...over,
  });

describe('order saga (R3-R6)', () => {
  const svc = new OrderService();
  beforeEach(() => {
    orders.clear();
    deliveries.length = 0;
    seed();
  });

  test('InventoryReserved on CREATED emits PaymentRequested with the order amount', async () => {
    const trx = makeTrx();
    await svc.processInventoryReserved(ev('InventoryReserved'), trx);
    const req = trx.emitted.find((e) => e.type === 'PaymentRequested');
    expect(req.payload).toMatchObject({
      orderId: ORDER,
      amount: 75000,
      amountVnd: 75000,
      paymentMethod: 'CARD',
    });
    expect(orders.get(ORDER).inventory_status).toBe('RESERVED');
    expect(orders.get(ORDER).status).toBe('CREATED');
  });

  test('PaymentAuthorized records the fact; the paid order WAITS in CREATED (no dispatch)', async () => {
    seed({ inventory_status: 'RESERVED' });
    const trx = makeTrx();
    await svc.processPaymentAuthorized(ev('PaymentAuthorized'), trx);
    expect(orders.get(ORDER)).toMatchObject({ status: 'CREATED', payment_status: 'AUTHORIZED' });
    expect(deliveries).toEqual([]);
    expect(trx.emitted).toEqual([]);
  });

  test('merchant accept -> SEARCHING_DRIVER (dispatch-service polls; no delivery row), idempotent', async () => {
    seed({ inventory_status: 'RESERVED', payment_status: 'AUTHORIZED' });
    pool.connect.mockResolvedValue(makeClient());
    await svc.merchantAccept(ORDER, { role: 'merchant', actorId: 'm1' });
    expect(orders.get(ORDER)).toMatchObject({ status: 'SEARCHING_DRIVER' });
    expect(orders.get(ORDER).merchant_accepted_at).toBeTruthy();
    expect(deliveries).toEqual([]); // no waiting row any more
    const again = await svc.merchantAccept(ORDER, { role: 'merchant', actorId: 'm1' });
    expect(again.status).toBe('SEARCHING_DRIVER');
    expect(deliveries).toEqual([]); // no waiting row any more
  });

  test('merchant accept confirms the reserved stock; nothing earlier does', async () => {
    const t = makeTrx();
    await svc.processInventoryReserved(ev('InventoryReserved'), t);
    await svc.processPaymentAuthorized(ev('PaymentAuthorized'), t);
    expect(types(t)).not.toContain('ConfirmInventoryCommand');

    const client = makeClient();
    pool.connect.mockResolvedValue(client);
    await svc.merchantAccept(ORDER, { role: 'merchant', actorId: 'm1' });
    expect(client.emitted.filter((e) => e.type === 'ConfirmInventoryCommand')).toEqual([
      { type: 'ConfirmInventoryCommand', payload: { orderId: ORDER } },
    ]);
  });

  test('merchant accept before payment/stock is ready is refused (ORDER_NOT_READY)', async () => {
    seed({ inventory_status: 'RESERVED' }); // payment still PENDING
    pool.connect.mockResolvedValue(makeClient());
    await expect(svc.merchantAccept(ORDER, { role: 'merchant' })).rejects.toMatchObject({
      code: 'ORDER_NOT_READY',
    });
    expect(orders.get(ORDER).status).toBe('CREATED');
  });

  test('merchant reject -> CANCELLED with refund + inventory release; no delivery', async () => {
    seed({ inventory_status: 'RESERVED', payment_status: 'AUTHORIZED' });
    const client = makeClient();
    pool.connect.mockResolvedValue(client);
    await svc.merchantReject(ORDER, 'OUT_OF_STOCK_AT_STORE', { role: 'merchant', actorId: 'm1' });
    expect(orders.get(ORDER).status).toBe('CANCELLED');
    expect(types(client)).toEqual(
      expect.arrayContaining(['OrderCancelled', 'RefundPaymentCommand', 'ReleaseInventoryCommand']),
    );
    expect(deliveries).toEqual([]);
    // acknowledgements settle the facts
    const t = makeTrx();
    await svc.processPaymentRefunded(ev('PaymentRefunded'), t);
    await svc.processInventoryReleased(ev('InventoryReleased'), t);
    expect(orders.get(ORDER)).toMatchObject({
      payment_status: 'REFUNDED',
      inventory_status: 'RELEASED',
    });
  });

  test('customer cancel before accept OK; after accept 409 MERCHANT_ALREADY_ACCEPTED', async () => {
    seed({
      inventory_status: 'RESERVED',
      payment_status: 'AUTHORIZED',
      merchant_accepted_at: '2026-12-05T00:00:00Z',
      status: 'SEARCHING_DRIVER',
    });
    pool.connect.mockResolvedValue(makeClient());
    await expect(svc.cancelOrder(ORDER, USER)).rejects.toMatchObject({
      code: 'MERCHANT_ALREADY_ACCEPTED',
    });
    expect(orders.get(ORDER).status).toBe('SEARCHING_DRIVER');
    seed({ status: 'SEARCHING_DRIVER' }); // not accepted flag but already searching
    await expect(svc.cancelOrder(ORDER, USER)).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    });
  });

  test('payment decline -> FAILED (SYSTEM) + ReleaseInventoryCommand + OrderFailed', async () => {
    seed({ inventory_status: 'RESERVED' });
    const trx = makeTrx();
    await svc.processFailure(
      ev('PaymentFailed', { reason: 'CARD_DECLINED', traceId: 'trace-1' }),
      trx,
      'PaymentFailed',
    );
    expect(orders.get(ORDER)).toMatchObject({ status: 'FAILED', payment_status: 'FAILED' });
    expect(types(trx)).toEqual(expect.arrayContaining(['OrderFailed', 'ReleaseInventoryCommand']));
    expect(types(trx)).not.toContain('RefundPaymentCommand');
  });

  test('ReservationFailed -> FAILED without any release/refund', async () => {
    const trx = makeTrx();
    await svc.processFailure(
      ev('ReservationFailed', { reason: 'INSUFFICIENT_STOCK:x' }),
      trx,
      'InventoryFailed',
    );
    expect(orders.get(ORDER)).toMatchObject({ status: 'FAILED', inventory_status: 'FAILED' });
    expect(types(trx)).not.toContain('ReleaseInventoryCommand');
    expect(types(trx)).not.toContain('RefundPaymentCommand');
  });

  test('customer cancel after authorize (before accept) -> CANCELLED + RefundPaymentCommand + ReleaseInventoryCommand', async () => {
    seed({ payment_status: 'AUTHORIZED', inventory_status: 'RESERVED' });
    const trx = makeTrx();
    pool.connect.mockResolvedValue({ query: trx.query, release: jest.fn() });
    await svc.cancelOrder(ORDER, USER);
    await expect(svc.cancelOrder(ORDER, 'someone-else')).rejects.toThrow(/denied/i);
    expect(orders.get(ORDER).status).toBe('CANCELLED');
    expect(types(trx)).toEqual(
      expect.arrayContaining(['OrderCancelled', 'RefundPaymentCommand', 'ReleaseInventoryCommand']),
    );
    expect(deliveries).toEqual([]); // nobody is offered a dead order
  });

  test('late PaymentAuthorized after cancel is refunded by reconcile, order stays CANCELLED', async () => {
    seed({ status: 'CANCELLED', inventory_status: 'RELEASED' });
    const trx = makeTrx();
    await svc.processPaymentAuthorized(ev('PaymentAuthorized'), trx);
    expect(orders.get(ORDER).status).toBe('CANCELLED');
    expect(orders.get(ORDER).payment_status).toBe('AUTHORIZED');
    expect(types(trx)).toEqual(['RefundPaymentCommand']);
  });

  test('late InventoryReserved after failure is released', async () => {
    seed({ status: 'FAILED' });
    const trx = makeTrx();
    await svc.processInventoryReserved(ev('InventoryReserved'), trx);
    expect(types(trx)).toEqual(['ReleaseInventoryCommand']);
  });

  test('consumers are idempotent: replays change nothing and emit nothing new', async () => {
    seed({ inventory_status: 'RESERVED' });
    seed({ inventory_status: 'RESERVED', status: 'SEARCHING_DRIVER', payment_status: 'PENDING' });
    const t1 = makeTrx();
    await svc.processPaymentAuthorized(ev('PaymentAuthorized'), t1);
    const t2 = makeTrx();
    await svc.processPaymentAuthorized(ev('PaymentAuthorized'), t2); // new eventId, same fact
    await svc.processInventoryReserved(ev('InventoryReserved'), t2); // payment no longer PENDING
    expect(orders.get(ORDER).status).toBe('SEARCHING_DRIVER');
    expect(t2.emitted).toEqual([]);
    expect(deliveries).toEqual([]); // no waiting row any more

    // refund/release acknowledgements settle the facts and stop the compensation loop
    seed({ status: 'CANCELLED', payment_status: 'AUTHORIZED', inventory_status: 'RESERVED' });
    const t3 = makeTrx();
    await svc.processPaymentRefunded(ev('PaymentRefunded'), t3);
    await svc.processInventoryReleased(ev('InventoryReleased'), t3);
    expect(types(t3)).toEqual(['ReleaseInventoryCommand']); // from the first reconcile, before release ack
    const t4 = makeTrx();
    await svc.processInventoryReleased(ev('InventoryReleased'), t4);
    expect(t4.emitted).toEqual([]);
  });

  test('role rules: merchant cannot move an order, customer cannot fail one', async () => {
    seed({ status: 'SEARCHING_DRIVER' });
    await expect(
      svc.changeOrderStatus(ORDER, 'ASSIGNED', { role: 'merchant' }, null, makeTrx()),
    ).rejects.toThrow(/forbidden/i);
    seed();
    await expect(
      svc.changeOrderStatus(ORDER, 'FAILED', { role: 'customer' }, null, makeTrx()),
    ).rejects.toThrow(/forbidden/i);
    await expect(
      svc.changeOrderStatus(ORDER, 'DELIVERED', { role: 'system' }, null, makeTrx()),
    ).rejects.toThrow(/not permitted/i);
  });
});
