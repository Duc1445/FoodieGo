import { jest } from '@jest/globals';

jest.unstable_mockModule('../config/database.js', () => ({
  default: { connect: jest.fn(), query: jest.fn(), on: jest.fn() },
}));
const { RideService } = await import('../modules/ride/ride.service.js');
const { OrderService } = await import('../modules/order/services/order.service.js');

const USER = '22222222-2222-4222-8222-222222222222';
const OTHER = '44444444-4444-4444-8444-444444444444';
const DN_A = { lat: 16.06, lng: 108.22 };
const DN_B = { lat: 16.07, lng: 108.23 };
const HUE = { lat: 16.46, lng: 107.59 };

const store = new Map();
const redis = {
  get: jest.fn(async (k) => store.get(k) ?? null),
  set: jest.fn(async (k, v) => store.set(k, v)),
  del: jest.fn(async (k) => (store.delete(k) ? 1 : 0)),
};
const graphFor = () => ({
  route: () => ({
    polyline: [
      [16.06, 108.22],
      [16.07, 108.23],
    ],
    distanceM: 4200,
  }),
});

function make() {
  const calls = [];
  const orderService = {
    _inTx: async (_t, fn) => fn({ tx: true }),
    changeOrderStatus: jest.fn(async (...a) => calls.push(a)),
    getOrderDetail: jest.fn(async (id) => ({ id, status: 'SEARCHING_DRIVER' })),
  };
  const orderRepository = { createRideOrder: jest.fn(async () => 'ride-1') };
  return {
    calls,
    orderService,
    orderRepository,
    svc: new RideService({ redis, orderService, orderRepository, graphFor }),
  };
}

beforeEach(() => {
  store.clear();
  jest.clearAllMocks();
});

describe('ride quote', () => {
  test('Da Nang 4.2 km at surge 1.0 is 26000 VND; stored for 120 s', async () => {
    const { svc } = make();
    const q = await svc.quote(USER, { pickup: DN_A, dropoff: DN_B });
    expect(q).toMatchObject({
      cityId: 'danang',
      distanceM: 4200,
      fareVnd: 26000,
      surgeMultiplier: 1,
    });
    const [key, json, ex, ttl] = redis.set.mock.calls[0];
    expect(key).toBe(`gf:quote:${q.quoteId}`);
    expect([ex, ttl]).toEqual(['EX', 120]);
    expect(JSON.parse(json)).toMatchObject({ userId: USER, fareVnd: 26000 });
  });

  test('surge from gf:surge:<city> multiplies the fare', async () => {
    store.set('gf:surge:danang', '1.50');
    const { svc } = make();
    const q = await svc.quote(USER, { pickup: DN_A, dropoff: DN_B });
    expect(q.surgeMultiplier).toBe(1.5);
    expect(q.fareVnd).toBe(39000);
  });

  test('two cities, or a disabled city: 400 CITY_NOT_SERVED', async () => {
    const { svc } = make();
    await expect(svc.quote(USER, { pickup: DN_A, dropoff: HUE })).rejects.toMatchObject({
      statusCode: 400,
      code: 'CITY_NOT_SERVED',
    });
    await expect(svc.quote(USER, { pickup: HUE, dropoff: HUE })).rejects.toMatchObject({
      code: 'CITY_NOT_SERVED',
    });
  });
});

describe('create ride', () => {
  test("another user's quote or an expired one: 409 QUOTE_EXPIRED with a fresh quote", async () => {
    const { svc, orderRepository } = make();
    const q = await svc.quote(OTHER, { pickup: DN_A, dropoff: DN_B });
    const body = { quoteId: q.quoteId, pickup: DN_A, dropoff: DN_B, paymentMethod: 'cash' };
    await expect(svc.createRide(USER, body)).rejects.toMatchObject({
      statusCode: 409,
      code: 'QUOTE_EXPIRED',
      quote: { fareVnd: 26000 },
    });
    await expect(svc.createRide(USER, { ...body, quoteId: 'gone' })).rejects.toMatchObject({
      code: 'QUOTE_EXPIRED',
    });
    expect(orderRepository.createRideOrder).not.toHaveBeenCalled();
  });

  test('valid quote: CREATED then SEARCHING_DRIVER as SYSTEM, fare from the quote, quote is single use', async () => {
    const { svc, orderRepository, calls } = make();
    const q = await svc.quote(USER, { pickup: DN_A, dropoff: DN_B });
    const out = await svc.createRide(USER, {
      quoteId: q.quoteId,
      pickup: DN_A,
      dropoff: DN_B,
      paymentMethod: 'cash',
    });
    expect(out).toMatchObject({ id: 'ride-1', status: 'SEARCHING_DRIVER' });
    expect(orderRepository.createRideOrder.mock.calls[0][1]).toMatchObject({
      userId: USER,
      fareVnd: 26000,
      cityId: 'danang',
      distanceM: 4200,
    });
    expect(calls[0].slice(0, 3)).toEqual([
      'ride-1',
      'SEARCHING_DRIVER',
      expect.objectContaining({ role: 'system' }),
    ]);
    await expect(
      svc.createRide(USER, { quoteId: q.quoteId, pickup: DN_A, dropoff: DN_B }),
    ).rejects.toMatchObject({ code: 'QUOTE_EXPIRED' });
  });

  test('non-cash payment is refused', async () => {
    const { svc } = make();
    await expect(
      svc.createRide(USER, { pickup: DN_A, dropoff: DN_B, paymentMethod: 'card' }),
    ).rejects.toMatchObject({ code: 'CASH_ONLY' });
  });
});

describe('ride cancel by the customer', () => {
  const ORDER = '11111111-1111-4111-8111-111111111111';
  const rows = new Map();

  const cancelWith = async (status) => {
    const emitted = [];
    const client = {
      release: jest.fn(),
      query: jest.fn(async (sql, params) => {
        if (/FOR UPDATE/.test(sql)) {
          return {
            rows: [
              {
                id: ORDER,
                user_id: USER,
                status,
                service_type: 'RIDE',
                total: '26000',
                payment_method: 'cash',
                payment_status: 'COD_PENDING',
                inventory_status: 'NONE',
                dispatch_fencing_token: 0,
              },
            ],
          };
        }
        if (/SELECT user_id FROM orders/.test(sql)) return { rows: [{ user_id: USER }] };
        if (/INSERT INTO outbox_events/.test(sql)) emitted.push(params[0]);
        rows.set(sql, params);
        return { rows: [] };
      }),
    };
    const pool = (await import('../config/database.js')).default;
    pool.connect.mockResolvedValue(client);
    return { emitted, run: () => new OrderService().cancelOrder(ORDER, USER) };
  };

  test.each(['SEARCHING_DRIVER', 'ASSIGNED'])('allowed in %s, no refund', async (status) => {
    const { emitted, run } = await cancelWith(status);
    await expect(run()).resolves.toMatchObject({ status: 'CANCELLED' });
    expect(emitted).toContain('OrderCancelled');
    expect(emitted).not.toContain('RefundPaymentCommand');
  });

  test('not once the passenger is picked up', async () => {
    const { run } = await cancelWith('PICKED_UP');
    await expect(run()).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
  });
});
