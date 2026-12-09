import { jest } from '@jest/globals';

const db = await import('../test-support/fake-order-db.js');
const { orders, deliveries, seed, makeTrx, types, ORDER, DRIVER, OTHER_DRIVER } = db;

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
const { default: orderRoutes } = await import('../modules/order/routes/order.routes.js');

const secret = 'test-secret';
process.env.JWT_SECRET = secret;
const tok = (id, role) => `Bearer ${signJwt({ id, role }, secret)}`;
const app = express().use(express.json()).use('/orders', orderRoutes);
app.use((err, _req, res, _next) =>
  res.status(err.statusCode || 500).json({ success: false, code: err.code, message: err.message }),
);
let client;

beforeEach(() => {
  orders.clear();
  deliveries.clear();
  seed({ status: 'ASSIGNED', driver_id: DRIVER });
  deliveries.set(ORDER, { driver_id: DRIVER, status: 'accepted' });
  client = makeTrx();
  pool.connect.mockResolvedValue(client);
});

const post = (who, status) =>
  request(app).post(`/orders/${ORDER}/driver-status`).set('Authorization', who).send({ status });

describe('POST /orders/:id/driver-status', () => {
  test('a malformed order id is a 400, not a 500', async () => {
    const r = await request(app)
      .post('/orders/not-a-uuid/driver-status')
      .set('Authorization', tok(DRIVER, 'driver'))
      .send({ status: 'PICKED_UP' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('INVALID_ORDER_ID');
  });

  test('another driver: 403 NOT_YOUR_ORDER and nothing changes', async () => {
    const res = await post(tok(OTHER_DRIVER, 'driver'), 'PICKED_UP');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_YOUR_ORDER');
    expect(orders.get(ORDER).status).toBe('ASSIGNED');
  });

  test('customers and anonymous callers are refused', async () => {
    expect((await post(tok(db.USER, 'customer'), 'PICKED_UP')).status).toBe(403);
    expect((await request(app).post(`/orders/${ORDER}/driver-status`).send({})).status).toBe(401);
  });

  test('the assigned driver moves ASSIGNED -> PICKED_UP -> DELIVERED; cash is collected', async () => {
    const a = await post(tok(DRIVER, 'driver'), 'PICKED_UP');
    expect(a.status).toBe(200);
    expect(orders.get(ORDER).status).toBe('PICKED_UP');
    expect(deliveries.get(ORDER).status).toBe('picked_up');

    const b = await post(tok(DRIVER, 'driver'), 'DELIVERED');
    expect(b.status).toBe(200);
    expect(orders.get(ORDER).status).toBe('DELIVERED');
    expect(types(client)).toContain('CashCollected');
  });

  test('a replay is a no-op; skipping a step or an unknown status is refused', async () => {
    expect((await post(tok(DRIVER, 'driver'), 'DELIVERED')).status).toBe(409);
    expect((await post(tok(DRIVER, 'driver'), 'ASSIGNED')).status).toBe(400);
    await post(tok(DRIVER, 'driver'), 'PICKED_UP');
    client.emitted.length = 0;
    expect((await post(tok(DRIVER, 'driver'), 'PICKED_UP')).status).toBe(200);
    expect(client.emitted).toEqual([]);
  });
});
