import { jest } from '@jest/globals';

jest.unstable_mockModule('../config/database.js', () => {
  return {
    default: {
      query: jest.fn(),
      on: jest.fn(),
      connect: jest.fn(),
    },
  };
});

process.env.JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret';
const orderSvc = {
  getOrderDetail: jest.fn().mockResolvedValue({
    status: 'ASSIGNED',
    userId: '123e4567-e89b-12d3-a456-426614174001',
    driverId: '123e4567-e89b-12d3-a456-426614174003',
  }),
  changeOrderStatus: jest.fn().mockResolvedValue({}),
  driverStatus: jest.fn().mockResolvedValue({}),
};
jest.unstable_mockModule('../modules/order/services/order.service.js', () => ({
  OrderService: class {
    constructor() {
      return orderSvc;
    }
  },
}));

const pool = (await import('../config/database.js')).default;
const app = (await import('../app.js')).default;
const { default: request } = await import('supertest');
import jwt from 'jsonwebtoken';

describe('Delivery Routes', () => {
  const token = jwt.sign(
    { id: '123e4567-e89b-12d3-a456-426614174001', role: 'customer' },
    'fallback_secret',
    { expiresIn: '1h' },
  );
  const driverToken = jwt.sign(
    { id: '123e4567-e89b-12d3-a456-426614174003', role: 'driver' },
    'fallback_secret',
    { expiresIn: '1h' },
  );
  const orderId = '123e4567-e89b-12d3-a456-426614174004';
  const deliveryId = '123e4567-e89b-12d3-a456-426614174005';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /api/v1/delivery/order/:orderId - should return delivery info', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: deliveryId, status: 'waiting' }] });
    const res = await request(app)
      .get(`/api/v1/delivery/order/${orderId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  it('GET /api/v1/delivery/order/:orderId - a customer who does not own the order gets 403 and no delivery is read', async () => {
    const stranger = jwt.sign(
      { id: '123e4567-e89b-12d3-a456-4266141740ff', role: 'customer' },
      'fallback_secret',
      { expiresIn: '1h' },
    );
    const res = await request(app)
      .get(`/api/v1/delivery/order/${orderId}`)
      .set('Authorization', `Bearer ${stranger}`);
    expect(res.status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('GET /api/v1/delivery/order/:orderId - another driver gets 403; the assigned driver and an admin get 200', async () => {
    const other = jwt.sign(
      { id: '123e4567-e89b-12d3-a456-4266141740aa', role: 'driver' },
      'fallback_secret',
      { expiresIn: '1h' },
    );
    const admin = jwt.sign({ id: 'a-1', role: 'admin' }, 'fallback_secret', { expiresIn: '1h' });
    const get = (t) =>
      request(app).get(`/api/v1/delivery/order/${orderId}`).set('Authorization', `Bearer ${t}`);
    expect((await get(other)).status).toBe(403);
    pool.query.mockResolvedValueOnce({ rows: [{ id: deliveryId, status: 'accepted' }] });
    expect((await get(driverToken)).status).toBe(200);
    pool.query.mockResolvedValueOnce({ rows: [{ id: deliveryId, status: 'accepted' }] });
    expect((await get(admin)).status).toBe(200);
  });

  it('PATCH /api/v1/delivery/:id/accept - self accept was removed: 410 SELF_ACCEPT_REMOVED', async () => {
    const res = await request(app)
      .patch(`/api/v1/delivery/${deliveryId}/accept`)
      .set('Authorization', `Bearer ${driverToken}`);
    expect(res.status).toBe(410);
    expect(res.body.code).toBe('SELF_ACCEPT_REMOVED');
  });

  it('GET /api/v1/delivery?status=waiting - removed too', async () => {
    const res = await request(app)
      .get('/api/v1/delivery?status=waiting')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(res.status).toBe(410);
    expect(res.body.code).toBe('SELF_ACCEPT_REMOVED');
  });

  it('PATCH /api/v1/delivery/:id/status - picked_up then delivered drive PICKED_UP / DELIVERED', async () => {
    for (const [status, target] of [
      ['picked_up', 'PICKED_UP'],
      ['delivered', 'DELIVERED'],
    ]) {
      orderSvc.driverStatus.mockClear();
      pool.query.mockResolvedValueOnce({
        rows: [
          {
            id: deliveryId,
            order_id: orderId,
            driver_id: '123e4567-e89b-12d3-a456-426614174003',
            status: 'x',
          },
        ],
      });
      pool.query.mockResolvedValueOnce({ rows: [{ id: deliveryId, status }] });
      const res = await request(app)
        .patch(`/api/v1/delivery/${deliveryId}/status`)
        .set('Authorization', `Bearer ${driverToken}`)
        .send({ status });
      expect(res.status).toBe(200);
      expect(orderSvc.driverStatus).toHaveBeenCalledWith(
        orderId,
        '123e4567-e89b-12d3-a456-426614174003',
        target,
      );
    }
  });

  it('PATCH /api/v1/delivery/:id/status - should update status', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [
        {
          id: deliveryId,
          order_id: orderId,
          driver_id: '123e4567-e89b-12d3-a456-426614174003',
          status: 'accepted',
        },
      ],
    });
    pool.query.mockResolvedValueOnce({ rows: [{ id: deliveryId, status: 'delivering' }] });
    const res = await request(app)
      .patch(`/api/v1/delivery/${deliveryId}/status`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ status: 'delivering' });
    expect(res.status).toBe(200);
  });

  it('PATCH /api/v1/delivery/:id/status - should return 404 if not found', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .patch(`/api/v1/delivery/${deliveryId}/status`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ status: 'delivering' });
    expect(res.status).toBe(404);
  });

  it('PATCH /api/v1/delivery/:id/status - another driver gets 403 for any status, nothing written', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{ id: deliveryId, order_id: orderId, driver_id: 'someone-else', status: 'accepted' }],
    });
    const res = await request(app)
      .patch(`/api/v1/delivery/${deliveryId}/status`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ status: 'delivering' });
    expect(res.status).toBe(403);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  it('GET /health - should return 200', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
  });
});
