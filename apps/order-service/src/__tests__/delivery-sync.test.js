import { jest } from '@jest/globals';

const orderSvc = { driverStatus: jest.fn() };
const repo = { findById: jest.fn(), updateStatus: jest.fn() };
const log = { error: jest.fn(), info: jest.fn(), warn: jest.fn() };

jest.unstable_mockModule('../modules/order/services/order.service.js', () => ({
  OrderService: class {
    constructor() {
      return orderSvc;
    }
  },
}));
jest.unstable_mockModule('../modules/delivery/repositories/delivery.repository.js', () => repo);
jest.unstable_mockModule('../config/logger.js', () => ({ logger: log }));
jest.unstable_mockModule('../config/database.js', () => ({
  default: { query: jest.fn(), on: jest.fn() },
}));

const { updateStatus } = await import('../modules/delivery/services/delivery.service.js');
const { metrics } = await import('../config/metrics.js');

const counter = async () => {
  const m =
    (await metrics.getMetrics()).match(
      /delivery_order_status_sync_failures_total\{[^}]*\} (\d+)/g,
    ) || [];
  return m.reduce((n, l) => n + Number(l.split(' ').pop()), 0);
};

describe('R9: DeliveryService never swallows order status sync errors', () => {
  beforeEach(() => jest.clearAllMocks());

  test('failed sync is logged, counted on /metrics and re-thrown; delivery row untouched', async () => {
    repo.findById.mockResolvedValue({ id: 'd1', order_id: 'o1', driver_id: 'drv' });
    orderSvc.driverStatus.mockRejectedValue(new Error('boom'));
    const before = await counter();

    await expect(updateStatus('d1', 'picked_up', { actorId: 'drv' })).rejects.toThrow('boom');

    expect(log.error).toHaveBeenCalledTimes(1);
    expect(await counter()).toBe(before + 1);
    expect(repo.updateStatus).not.toHaveBeenCalled();
  });

  test("a driver cannot move another driver's order (NOT_YOUR_ORDER comes from the order service)", async () => {
    repo.findById.mockResolvedValue({ id: 'd1', order_id: 'o1', driver_id: 'drv' });
    orderSvc.driverStatus.mockRejectedValue(Object.assign(new Error('x'), { statusCode: 403 }));
    await expect(updateStatus('d1', 'picked_up', { actorId: 'drv2' })).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(orderSvc.driverStatus).toHaveBeenCalledWith('o1', 'drv2', 'PICKED_UP');
    expect(repo.updateStatus).not.toHaveBeenCalled();
  });

  test('delivered goes through the same driverStatus logic, then updates the row', async () => {
    repo.findById.mockResolvedValue({ id: 'd1', order_id: 'o1', driver_id: 'drv' });
    repo.updateStatus.mockResolvedValue({ id: 'd1', status: 'delivered' });
    orderSvc.driverStatus.mockResolvedValue({});
    await updateStatus('d1', 'delivered', { actorId: 'drv' });
    expect(orderSvc.driverStatus).toHaveBeenCalledWith('o1', 'drv', 'DELIVERED');
    expect(repo.updateStatus).toHaveBeenCalledWith('d1', 'delivered');
  });
});
