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
const { OrderService } = await import('../modules/order/services/order.service.js');
const { createInternalRouter } = await import('../routes/internal.routes.js');
const { default: express } = await import('express');
const { default: request } = await import('supertest');

const app = express()
  .use(express.json())
  .use('/internal', createInternalRouter(new OrderService()));
const T = { 'x-internal-token': 'dev-only-internal-token' };
let client;

beforeEach(() => {
  orders.clear();
  deliveries.clear();
  seed();
  client = makeTrx();
  pool.connect.mockResolvedValue(client);
});

describe('internal dispatch API', () => {
  test('missing or wrong x-internal-token: 401', async () => {
    const url = `/internal/orders/${ORDER}/assign`;
    expect((await request(app).post(url).send({})).status).toBe(401);
    expect((await request(app).post(url).set('x-internal-token', 'no').send({})).status).toBe(401);
    expect((await request(app).get('/internal/dispatch/searching')).status).toBe(401);
  });

  test('assign with token 5 when the DB holds 7: 409 STALE_FENCING_TOKEN, nothing written', async () => {
    seed({ dispatch_fencing_token: 7 });
    const res = await request(app)
      .post(`/internal/orders/${ORDER}/assign`)
      .set(T)
      .send({ driverId: DRIVER, fencingToken: 5 });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ success: false, code: 'STALE_FENCING_TOKEN' });
    expect(orders.get(ORDER)).toMatchObject({ status: 'SEARCHING_DRIVER', driver_id: null });
  });

  test('a token equal to the stored one is also stale (strictly increasing)', async () => {
    seed({ dispatch_fencing_token: 7 });
    const res = await request(app)
      .post(`/internal/orders/${ORDER}/assign`)
      .set(T)
      .send({ driverId: DRIVER, fencingToken: 7 });
    expect(res.body.code).toBe('STALE_FENCING_TOKEN');
  });

  test('valid assign: driver_id, token and an accepted delivery row', async () => {
    const res = await request(app)
      .post(`/internal/orders/${ORDER}/assign`)
      .set(T)
      .send({ driverId: DRIVER, fencingToken: 8 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ASSIGNED', driverId: DRIVER });
    expect(orders.get(ORDER)).toMatchObject({ driver_id: DRIVER, dispatch_fencing_token: 8 });
    expect(deliveries.get(ORDER)).toEqual({ driver_id: DRIVER, status: 'accepted' });
  });

  test('assign on an order that is no longer searching: 409 INVALID_TRANSITION', async () => {
    seed({ status: 'CANCELLED' });
    const res = await request(app)
      .post(`/internal/orders/${ORDER}/assign`)
      .set(T)
      .send({ driverId: DRIVER, fencingToken: 9 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });

  test('bad body: 400', async () => {
    const res = await request(app).post(`/internal/orders/${ORDER}/assign`).set(T).send({});
    expect(res.status).toBe(400);
  });

  test('fail on a FOOD cash order releases stock and never refunds', async () => {
    const res = await request(app)
      .post(`/internal/orders/${ORDER}/fail`)
      .set(T)
      .send({ reason: 'NO_DRIVER', fencingToken: 3 });
    expect(res.status).toBe(200);
    expect(orders.get(ORDER).status).toBe('FAILED');
    expect(types(client)).toContain('ReleaseInventoryCommand');
    expect(types(client)).not.toContain('RefundPaymentCommand');
  });

  test('fail on a card order refunds', async () => {
    seed({ payment_method: 'CARD', payment_status: 'AUTHORIZED' });
    await request(app)
      .post(`/internal/orders/${ORDER}/fail`)
      .set(T)
      .send({ reason: 'x', fencingToken: 3 });
    expect(types(client)).toContain('RefundPaymentCommand');
  });

  test('requeue: ASSIGNED back to SEARCHING_DRIVER, driver cleared, delivery row removed', async () => {
    seed({ status: 'ASSIGNED', driver_id: DRIVER, dispatch_fencing_token: 8 });
    deliveries.set(ORDER, { driver_id: DRIVER, status: 'accepted' });
    const res = await request(app)
      .post(`/internal/orders/${ORDER}/requeue`)
      .set(T)
      .send({ reason: 'DRIVER_TIMEOUT', fencingToken: 9 });
    expect(res.status).toBe(200);
    expect(orders.get(ORDER)).toMatchObject({
      status: 'SEARCHING_DRIVER',
      driver_id: null,
      dispatch_fencing_token: 9,
      search_started_at: 'now',
    });
    expect(deliveries.has(ORDER)).toBe(false);
  });

  test('flag-stuck marks only PICKED_UP orders', async () => {
    expect((await request(app).post(`/internal/orders/${ORDER}/flag-stuck`).set(T)).status).toBe(
      409,
    );
    seed({ status: 'PICKED_UP', driver_id: DRIVER });
    expect((await request(app).post(`/internal/orders/${ORDER}/flag-stuck`).set(T)).status).toBe(
      200,
    );
    expect(orders.get(ORDER).stuck).toBe(true);
  });

  test('GET /internal/dispatch/searching lists only SEARCHING_DRIVER orders', async () => {
    orders.set('other', { ...orders.get(ORDER), id: 'other', status: 'ASSIGNED' });
    const res = await request(app).get('/internal/dispatch/searching').set(T);
    expect(res.status).toBe(200);
    expect(res.body.map((o) => o.orderId)).toEqual([ORDER]);
  });
});
