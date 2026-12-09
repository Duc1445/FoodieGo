import { jest } from '@jest/globals';

const db = await import('../test-support/fake-order-db.js');
const { orders, deliveries, seed, makeTrx, ORDER, DRIVER } = db;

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
const { setRealtimeRedis } = await import('../config/realtime.js');
const { metrics } = await import('../config/metrics.js');

const redis = { publish: jest.fn(async () => 1) };
const svc = new OrderService();
const sent = () => redis.publish.mock.calls.map(([ch, body]) => [ch, JSON.parse(body)]);

beforeEach(() => {
  jest.clearAllMocks();
  orders.clear();
  deliveries.clear();
  seed();
  setRealtimeRedis(redis);
  pool.connect.mockResolvedValue(makeTrx());
});
afterAll(() => setRealtimeRedis(null));

describe('OrderStatusChanged realtime publish', () => {
  test('goes to the city, order and driver channels after the commit', async () => {
    const client = makeTrx();
    pool.connect.mockResolvedValue(client);
    await svc.changeOrderStatus(ORDER, 'ASSIGNED', {
      role: 'dispatcher',
      driverId: DRIVER,
      fencingToken: 1,
    });
    const calls = client.query.mock.calls.map(([sql]) => sql);
    expect(calls.at(-1)).toBe('COMMIT');
    const out = sent();
    expect(out.map(([ch]) => ch).sort()).toEqual(
      [`gf:rt:city:danang`, `gf:rt:driver:${DRIVER}`, `gf:rt:order:${ORDER}`].sort(),
    );
    expect(out[0][1]).toMatchObject({
      type: 'OrderStatusChanged',
      orderId: ORDER,
      cityId: 'danang',
      serviceType: 'FOOD',
      from: 'SEARCHING_DRIVER',
      to: 'ASSIGNED',
      driverId: DRIVER,
      pickup: { lat: 16.06, lng: 108.22 },
    });
    expect(typeof out[0][1].ts).toBe('number');
  });

  test('no driver channel while the order has no driver', async () => {
    await svc.changeOrderStatus(ORDER, 'CANCELLED', { role: 'system' });
    expect(
      sent()
        .map(([ch]) => ch)
        .sort(),
    ).toEqual([`gf:rt:city:danang`, `gf:rt:order:${ORDER}`]);
  });

  test('requeue also tells the driver who lost the order', async () => {
    seed({ status: 'ASSIGNED', driver_id: DRIVER });
    await svc.changeOrderStatus(ORDER, 'SEARCHING_DRIVER', {
      role: 'dispatcher',
      fencingToken: 2,
    });
    expect(sent().map(([ch]) => ch)).toContain(`gf:rt:driver:${DRIVER}`);
  });

  test('a rolled-back change publishes nothing', async () => {
    const client = makeTrx();
    pool.connect.mockResolvedValue(client);
    await expect(
      svc.changeOrderStatus(ORDER, 'DELIVERED', { role: 'system' }),
    ).rejects.toBeTruthy();
    expect(redis.publish).not.toHaveBeenCalled();
  });

  test('redis failing never fails the order change; it is counted', async () => {
    redis.publish.mockRejectedValue(new Error('redis down'));
    await expect(
      svc.changeOrderStatus(ORDER, 'CANCELLED', { role: 'system' }),
    ).resolves.toMatchObject({ status: 'CANCELLED' });
    await new Promise((r) => setImmediate(r));
    expect(await metrics.getMetrics()).toMatch(/realtime_publish_failures_total\{[^}]*\} [1-9]/);
    expect(await metrics.getMetrics()).toMatch(/orders_status_total\{[^}]*to="CANCELLED"/);
  });
});
