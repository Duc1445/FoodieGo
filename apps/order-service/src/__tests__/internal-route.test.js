import { jest } from '@jest/globals';

jest.unstable_mockModule('../config/database.js', () => ({
  default: { query: jest.fn(), on: jest.fn() },
}));
const { createInternalRouter } = await import('../routes/internal.routes.js');
const { default: express } = await import('express');
const { default: request } = await import('supertest');

const ID = '11111111-1111-4111-8111-111111111111';
const lookup = {
  orderId: ID,
  status: 'ASSIGNED',
  customerId: 'c',
  driverId: null,
  restaurantId: 'r',
  merchantUserIds: ['m1'],
};

describe('GET /internal/orders/:orderId', () => {
  const orderService = { getInternalOrder: jest.fn(async (id) => (id === ID ? lookup : null)) };
  const app = express().use('/internal', createInternalRouter(orderService));

  test('rejects missing / wrong token', async () => {
    expect((await request(app).get(`/internal/orders/${ID}`)).status).toBe(401);
    expect(
      (await request(app).get(`/internal/orders/${ID}`).set('x-internal-token', 'nope')).status,
    ).toBe(401);
  });

  test('200 with the contract shape, 404 for unknown or malformed ids', async () => {
    const ok = await request(app)
      .get(`/internal/orders/${ID}`)
      .set('x-internal-token', 'dev-only-internal-token');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual(lookup);
    const miss = await request(app)
      .get('/internal/orders/22222222-2222-4222-8222-222222222222')
      .set('x-internal-token', 'dev-only-internal-token');
    expect(miss.status).toBe(404);
    expect(
      (
        await request(app)
          .get('/internal/orders/not-a-uuid')
          .set('x-internal-token', 'dev-only-internal-token')
      ).status,
    ).toBe(404);
  });

  test('refuses the default token in production', () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    delete process.env.INTERNAL_SERVICE_TOKEN;
    expect(() => createInternalRouter(orderService)).toThrow(/default secret/);
    process.env.NODE_ENV = prev;
  });
});
