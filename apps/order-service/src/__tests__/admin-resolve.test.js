import { jest } from '@jest/globals';

const db = await import('../test-support/fake-order-db.js');
const { orders, deliveries, seed, makeTrx, types, ORDER, DRIVER } = db;

jest.unstable_mockModule('../config/database.js', () => ({
  default: { connect: jest.fn(), query: jest.fn(), on: jest.fn() },
}));
jest.unstable_mockModule(
  '../modules/order/repositories/order.repository.js',
  () => db.orderRepositoryModule,
);
jest.unstable_mockModule(
  '../modules/checkout/repositories/checkout.repository.js',
  () => db.checkoutRepositoryModule,
);
jest.unstable_mockModule(
  '../modules/delivery/repositories/delivery.repository.js',
  () => db.deliveryRepositoryModule,
);

const pool = (await import('../config/database.js')).default;
const { default: express } = await import('express');
const { default: request } = await import('supertest');
const { signJwt } = await import('@foodiego/shared-auth');
const { default: adminRoutes } = await import('../routes/admin.routes.js');

const secret = 'test-secret';
process.env.JWT_SECRET = secret;
const tok = (role) => `Bearer ${signJwt({ id: db.USER, role }, secret)}`;
const app = express().use(express.json()).use('/api/v1', adminRoutes);
app.use((err, _req, res, _next) =>
  res.status(err.statusCode || 500).json({ success: false, code: err.code, message: err.message }),
);
let client;

beforeEach(() => {
  orders.clear();
  deliveries.clear();
  seed({ status: 'PICKED_UP', driver_id: DRIVER, stuck: true });
  client = makeTrx();
  pool.connect.mockResolvedValue(client);
});

const resolve = (role, body) =>
  request(app)
    .post(`/api/v1/admin/orders/${ORDER}/resolve`)
    .set('Authorization', tok(role))
    .send(body);

describe('POST /admin/orders/:id/resolve', () => {
  test('admin only', async () => {
    expect((await resolve('driver', { action: 'DELIVERED' })).status).toBe(403);
    expect((await resolve('customer', { action: 'DELIVERED' })).status).toBe(403);
    expect(orders.get(ORDER).status).toBe('PICKED_UP');
  });

  test('only PICKED_UP orders', async () => {
    seed({ status: 'ASSIGNED', driver_id: DRIVER });
    const res = await resolve('admin', { action: 'DELIVERED' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });

  test('DELIVERED: closes the order, clears the flag and records the cash', async () => {
    const res = await resolve('admin', {
      action: 'DELIVERED',
      reason: 'driver confirmed by phone',
    });
    expect(res.status).toBe(200);
    expect(orders.get(ORDER)).toMatchObject({ status: 'DELIVERED', stuck: false });
    expect(types(client)).toContain('CashCollected');
  });

  test('CANCELLED on a cash order: no refund and no stock release', async () => {
    const res = await resolve('admin', { action: 'CANCELLED', reason: 'driver unreachable' });
    expect(res.status).toBe(200);
    expect(orders.get(ORDER).status).toBe('CANCELLED');
    const t = types(client);
    expect(t).not.toContain('RefundPaymentCommand');
    expect(t).not.toContain('ReleaseInventoryCommand');
    expect(t).not.toContain('CashCollected');
  });

  test('CANCELLED on a card order still refunds, still no stock release', async () => {
    seed({
      status: 'PICKED_UP',
      driver_id: DRIVER,
      payment_method: 'CARD',
      payment_status: 'AUTHORIZED',
    });
    await resolve('admin', { action: 'CANCELLED', reason: 'lost' });
    expect(types(client)).toContain('RefundPaymentCommand');
    expect(types(client)).not.toContain('ReleaseInventoryCommand');
  });

  test('cancel needs a reason; unknown action refused', async () => {
    expect((await resolve('admin', { action: 'CANCELLED' })).status).toBe(400);
    expect((await resolve('admin', { action: 'FAILED' })).status).toBe(400);
  });
});
