import { jest } from '@jest/globals';

const orders = new Map();

jest.unstable_mockModule('../config/database.js', () => ({
  default: { connect: jest.fn(), query: jest.fn(), on: jest.fn() },
}));
jest.unstable_mockModule('../modules/order/repositories/order.repository.js', () => ({
  OrderRepository: class {
    async findByIdForUpdate(_t, id) {
      const o = orders.get(id);
      return o ? { ...o } : null;
    }
    async setFact(_t, id, column, value) {
      orders.get(id)[column] = value;
    }
    async markMerchantAccepted(_t, id) {
      orders.get(id).merchant_accepted_at ||= new Date().toISOString();
    }
    async setDispatch() {}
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
  createAssigned: jest.fn(),
  removeByOrder: jest.fn(),
  setStatusByOrder: jest.fn(),
}));

const pool = (await import('../config/database.js')).default;
const { OrderService } = await import('../modules/order/services/order.service.js');

const ORDER = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const DRIVER = '33333333-3333-4333-8333-333333333333';

const makeTrx = () => {
  const emitted = [];
  return {
    emitted,
    release: jest.fn(),
    query: jest.fn(async (sql, params) => {
      if (/INSERT INTO outbox_events/.test(sql)) {
        emitted.push({ type: params[0], payload: JSON.parse(params[4]) });
      }
      if (/SELECT user_id FROM orders/.test(sql)) return { rows: [{ user_id: USER }] };
      return { rows: [] };
    }),
  };
};
const types = (t) => t.emitted.map((e) => e.type);
const seed = (over = {}) =>
  orders.set(ORDER, {
    id: ORDER,
    user_id: USER,
    status: 'CREATED',
    total: '75000.00',
    payment_method: 'cash',
    payment_status: 'PENDING',
    inventory_status: 'PENDING',
    ...over,
  });
const ev = { eventId: '00000000-0000-4000-8000-000000000001', payload: { orderId: ORDER } };

describe('cash on delivery saga', () => {
  const svc = new OrderService();
  beforeEach(() => {
    orders.clear();
    seed();
  });

  test('InventoryReserved on a cash order: no PaymentRequested, payment_status COD_PENDING', async () => {
    const trx = makeTrx();
    await svc.processInventoryReserved(ev, trx);
    expect(types(trx)).not.toContain('PaymentRequested');
    expect(orders.get(ORDER)).toMatchObject({
      payment_status: 'COD_PENDING',
      inventory_status: 'RESERVED',
    });
  });

  test('card orders still request payment', async () => {
    seed({ payment_method: 'CARD' });
    const trx = makeTrx();
    await svc.processInventoryReserved(ev, trx);
    expect(types(trx)).toContain('PaymentRequested');
  });

  test('merchantAccept works for a cash order without authorization', async () => {
    seed({ payment_status: 'COD_PENDING', inventory_status: 'RESERVED' });
    pool.connect.mockResolvedValue(makeTrx());
    const out = await svc.merchantAccept(ORDER, { role: 'merchant', actorId: 'm1' });
    expect(out.status).toBe('SEARCHING_DRIVER');
  });

  test('cancelling a cash order never emits RefundPaymentCommand', async () => {
    seed({ payment_status: 'COD_PENDING', inventory_status: 'RESERVED' });
    const client = makeTrx();
    pool.connect.mockResolvedValue(client);
    await svc.cancelOrder(ORDER, USER);
    expect(types(client)).toContain('ReleaseInventoryCommand');
    expect(types(client)).not.toContain('RefundPaymentCommand');
    expect(types(client)).not.toContain('PaymentRequested');
  });

  test('DELIVERED on a cash order emits CashCollected with the order total', async () => {
    seed({ status: 'PICKED_UP', driver_id: DRIVER, payment_status: 'COD_PENDING' });
    const trx = makeTrx();
    await svc.changeOrderStatus(ORDER, 'DELIVERED', { role: 'driver', actorId: DRIVER }, null, trx);
    const cash = trx.emitted.find((e) => e.type === 'CashCollected');
    expect(cash.payload).toEqual({
      orderId: ORDER,
      amount: 75000,
      currency: 'VND',
      driverId: DRIVER,
    });
  });

  test('DELIVERED on a card order does not', async () => {
    seed({ status: 'PICKED_UP', driver_id: DRIVER, payment_method: 'CARD' });
    const trx = makeTrx();
    await svc.changeOrderStatus(ORDER, 'DELIVERED', { role: 'driver', actorId: DRIVER }, null, trx);
    expect(types(trx)).not.toContain('CashCollected');
  });
});
