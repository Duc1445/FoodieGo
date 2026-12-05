import { jest } from '@jest/globals';

jest.unstable_mockModule('../config/database.js', () => {
  const mockClient = {
    query: jest.fn(),
    release: jest.fn(),
  };
  return {
    default: {
      query: jest.fn(),
      connect: jest.fn().mockResolvedValue(mockClient),
    },
  };
});

// Mock Redis to prevent real connection attempts from hanging the test process
jest.unstable_mockModule('../config/redis.js', () => {
  const mockRedis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    quit: jest.fn().mockResolvedValue('OK'),
    disconnect: jest.fn(),
    on: jest.fn(),
  };
  return { default: mockRedis };
});

const db = (await import('../config/database.js')).default;
const mockClient = await db.connect();
const app = (await import('../app.js')).default;
const { default: request } = await import('supertest');
const jwt = await import('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret';
const JWT_SECRET = process.env.JWT_SECRET;
const customerId = '11111111-1111-1111-1111-111111111111';
const otherCustomerId = '22222222-2222-2222-2222-222222222222';
const customerToken = jwt.default.sign({ id: customerId, role: 'customer' }, JWT_SECRET, {
  expiresIn: '1h',
});
const adminToken = jwt.default.sign({ id: 'admin-id', role: 'admin' }, JWT_SECRET, {
  expiresIn: '1h',
});
const merchantToken = jwt.default.sign({ id: 'merchant-id', role: 'merchant' }, JWT_SECRET, {
  expiresIn: '1h',
});

describe('Order Routes & Logic', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /orders without token -> 401', async () => {
    const res = await request(app).get('/api/v1/orders');
    expect(res.status).toBe(401);
  });

  it('GET /orders with invalid token -> 401', async () => {
    const res = await request(app)
      .get('/api/v1/orders')
      .set('Authorization', 'Bearer invalid_token');
    expect(res.status).toBe(401);
  });

  it('User can get own order history', async () => {
    mockClient.query.mockResolvedValueOnce({ rows: [{ id: 'order-1', user_id: customerId }] });

    const res = await request(app)
      .get('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(mockClient.query).toHaveBeenCalledWith(expect.any(String), [customerId]);
  });

  it("User cannot access another user's order", async () => {
    mockClient.query.mockResolvedValueOnce({
      rows: [{ id: 'order-1', user_id: otherCustomerId, status: 'CREATED' }],
    });

    const res = await request(app)
      .get('/api/v1/orders/order-1')
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(403);
    expect(res.body.message).toContain('Access denied');
  });

  it('Merchant can get own orders', async () => {
    // Mock user_restaurants mapping
    db.query.mockResolvedValueOnce({ rows: [{ restaurant_id: 'rest-1' }] });
    // Mock getMerchantOrders
    mockClient.query.mockResolvedValueOnce({ rows: [{ id: 'order-1', restaurantId: 'rest-1' }] });

    const res = await request(app)
      .get('/api/v1/orders/merchant')
      .set('Authorization', `Bearer ${merchantToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
  });

  it('Merchant without restaurant mapping gets 403', async () => {
    // Mock user_restaurants mapping empty
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/v1/orders/merchant')
      .set('Authorization', `Bearer ${merchantToken}`);

    expect(res.status).toBe(403);
    expect(res.body.message).toContain('Merchant has no associated restaurant');
  });

  const orderRows = (status) => async (sql) => {
    if (/FOR UPDATE/.test(sql)) return { rows: [{ id: 'order-1', status }] };
    if (/FROM orders o/.test(sql)) {
      return { rows: [{ id: 'order-1', user_id: customerId, restaurant_id: 'rest-1', status }] };
    }
    return { rows: [] };
  };

  it('Invalid status transition rejected (409)', async () => {
    mockClient.query.mockImplementation(orderRows('CREATED'));
    const res = await request(app)
      .patch('/api/v1/orders/order-1/status')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'DELIVERED' });
    expect(res.status).toBe(409);
  });

  it('Merchants no longer drive order status (7-state model) -> 403', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ restaurant_id: 'rest-1' }] });
    mockClient.query.mockImplementation(orderRows('SEARCHING_DRIVER'));
    const res = await request(app)
      .patch('/api/v1/orders/order-1/status')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({ status: 'ASSIGNED' });
    expect(res.status).toBe(403);
  });

  it('Admin can cancel an order', async () => {
    mockClient.query.mockImplementation(orderRows('CREATED'));
    const res = await request(app)
      .patch('/api/v1/orders/order-1/status')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CANCELLED' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CANCELLED');
  });

  it('Customer can cancel own order via PATCH status while CREATED (before restaurant accepts)', async () => {
    for (const status of ['CREATED']) {
      const seen = [];
      let current = status;
      mockClient.query.mockImplementation(async (sql, params) => {
        if (/UPDATE orders SET status/.test(sql)) current = params[0];
        if (/INSERT INTO outbox_events/.test(sql)) seen.push(params[0]);
        if (/SELECT user_id FROM orders/.test(sql)) return { rows: [{ user_id: customerId }] };
        if (/FOR UPDATE/.test(sql)) {
          return {
            rows: [
              {
                id: 'order-1',
                status: current,
                payment_status: 'AUTHORIZED',
                inventory_status: 'RESERVED',
              },
            ],
          };
        }
        if (/FROM orders o/.test(sql)) {
          return {
            rows: [{ id: 'order-1', user_id: customerId, restaurant_id: 'rest-1', status }],
          };
        }
        return { rows: [] };
      });
      const res = await request(app)
        .patch('/api/v1/orders/order-1/status')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ status: 'CANCELLED' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CANCELLED');
      expect(seen).toEqual(
        expect.arrayContaining([
          'OrderCancelled',
          'RefundPaymentCommand',
          'ReleaseInventoryCommand',
        ]),
      );
    }
  });

  it('Customer cannot cancel another customer order, a later-stage order, or set other statuses', async () => {
    const detail = (owner, status) => async (sql) => {
      if (/SELECT user_id FROM orders/.test(sql)) return { rows: [{ user_id: owner }] };
      if (/FOR UPDATE/.test(sql)) return { rows: [{ id: 'order-1', status }] };
      if (/FROM orders o/.test(sql))
        return { rows: [{ id: 'order-1', user_id: owner, restaurant_id: 'rest-1', status }] };
      return { rows: [] };
    };
    mockClient.query.mockImplementation(detail(otherCustomerId, 'CREATED'));
    let res = await request(app)
      .patch('/api/v1/orders/order-1/status')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'CANCELLED' });
    expect(res.status).toBe(403);

    mockClient.query.mockImplementation(detail(customerId, 'SEARCHING_DRIVER'));
    res = await request(app)
      .patch('/api/v1/orders/order-1/status')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'CANCELLED' });
    expect(res.status).toBe(409);

    mockClient.query.mockImplementation(detail(customerId, 'CREATED'));
    res = await request(app)
      .patch('/api/v1/orders/order-1/status')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'DELIVERED' });
    expect(res.status).toBe(403);
  });

  it('Customer cancel is refused once the restaurant accepted (409 MERCHANT_ALREADY_ACCEPTED)', async () => {
    mockClient.query.mockImplementation(async (sql) => {
      if (/SELECT user_id FROM orders/.test(sql)) return { rows: [{ user_id: customerId }] };
      if (/FOR UPDATE/.test(sql)) {
        return {
          rows: [
            {
              id: 'order-1',
              status: 'SEARCHING_DRIVER',
              merchant_accepted_at: '2026-12-05T00:00:00Z',
            },
          ],
        };
      }
      return { rows: [] };
    });
    for (const call of [
      () => request(app).patch('/api/v1/orders/order-1/status').send({ status: 'CANCELLED' }),
      () => request(app).post('/api/v1/orders/order-1/cancel'),
    ]) {
      const res = await call().set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('MERCHANT_ALREADY_ACCEPTED');
    }
  });

  it('merchant-accept: owning merchant 200 (idempotent), other merchant 403, customer 403', async () => {
    const queries = [];
    mockClient.query.mockImplementation(async (sql) => {
      queries.push(sql);
      if (/FOR UPDATE/.test(sql)) {
        return {
          rows: [
            {
              id: 'order-1',
              status: 'CREATED',
              payment_status: 'AUTHORIZED',
              inventory_status: 'RESERVED',
            },
          ],
        };
      }
      if (/FROM orders o/.test(sql))
        return {
          rows: [
            { id: 'order-1', user_id: customerId, restaurant_id: 'rest-1', status: 'CREATED' },
          ],
        };
      return { rows: [] };
    });
    db.query.mockResolvedValue({ rows: [{ restaurant_id: 'rest-1' }] });
    for (let i = 0; i < 2; i++) {
      const ok = await request(app)
        .post('/api/v1/orders/order-1/merchant-accept')
        .set('Authorization', `Bearer ${merchantToken}`);
      expect(ok.status).toBe(200);
    }
    expect(queries.filter((q) => /merchant_accepted_at = COALESCE/.test(q))).toHaveLength(2);

    db.query.mockResolvedValue({ rows: [{ restaurant_id: 'rest-2' }] });
    const other = await request(app)
      .post('/api/v1/orders/order-1/merchant-accept')
      .set('Authorization', `Bearer ${merchantToken}`);
    expect(other.status).toBe(403);
    const cust = await request(app)
      .post('/api/v1/orders/order-1/merchant-accept')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(cust.status).toBe(403);
    db.query.mockReset();
  });

  it('Merchant role cannot update status of another restaurant order', async () => {
    // Mock user_restaurants mapping
    db.query.mockResolvedValueOnce({ rows: [{ restaurant_id: 'rest-1' }] });
    // Mock order detail
    mockClient.query.mockResolvedValueOnce({
      rows: [{ id: 'order-1', user_id: customerId, restaurant_id: 'rest-2', status: 'CONFIRMED' }],
    });

    const res = await request(app)
      .patch('/api/v1/orders/order-1/status')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({ status: 'CANCELLED' });

    expect(res.status).toBe(403);
    expect(res.body.message).toContain('Not authorized for this order');
  });

  it('Customer role cannot update status', async () => {
    const res = await request(app)
      .patch('/api/v1/orders/order-1/status')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'PREPARING' });

    expect(res.status).toBe(403);
    expect(res.body.message).toContain('Forbidden');
  });

  it('Admin can get orders if restaurant_id provided', async () => {
    // Mock restaurant exists
    db.query.mockResolvedValueOnce({ rows: [{ id: 'rest-1' }] });
    // Mock getMerchantOrders
    mockClient.query.mockResolvedValueOnce({ rows: [{ id: 'order-1', restaurantId: 'rest-1' }] });

    const res = await request(app)
      .get('/api/v1/orders/merchant?restaurant_id=rest-1')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
  });

  it('Admin missing restaurant_id gets 400', async () => {
    const res = await request(app)
      .get('/api/v1/orders/merchant')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Admin must specify a restaurant_id');
  });

  it('Admin invalid restaurant_id gets 404', async () => {
    // Mock restaurant doesn't exist
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/v1/orders/merchant?restaurant_id=invalid')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body.message).toContain('Restaurant not found');
  });
});
