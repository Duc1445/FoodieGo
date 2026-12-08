import { jest } from '@jest/globals';

const orderSvc = { getOrderDetail: jest.fn(), changeOrderStatus: jest.fn() };
const repo = { findById: jest.fn(), assignDriver: jest.fn(), updateStatus: jest.fn() };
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

const { assignDriver, updateStatus } =
  await import('../modules/delivery/services/delivery.service.js');
const { metrics } = await import('../config/metrics.js');

const counter = async () => {
  const m =
    (await metrics.getMetrics()).match(
      /delivery_order_status_sync_failures_total\{[^}]*\} (\d+)/g,
    ) || [];
  return m.reduce((n, l) => n + Number(l.split(' ').pop()), 0);
};

describe('R9: DeliveryService never swallows changeOrderStatus errors', () => {
  beforeEach(() => jest.clearAllMocks());

  test('failed sync is logged, counted on /metrics and re-thrown; delivery row untouched', async () => {
    repo.findById.mockResolvedValue({ id: 'd1', order_id: 'o1', status: 'waiting' });
    orderSvc.changeOrderStatus.mockRejectedValue(new Error('boom'));
    const before = await counter();

    await expect(assignDriver('d1', 'drv')).rejects.toThrow('boom');

    expect(log.error).toHaveBeenCalledTimes(1);
    expect(await counter()).toBe(before + 1);
    expect(repo.assignDriver).not.toHaveBeenCalled();
  });

  test('accept moves the order to ASSIGNED and updates the delivery', async () => {
    repo.findById.mockResolvedValue({ id: 'd1', order_id: 'o1', status: 'waiting' });
    orderSvc.changeOrderStatus.mockResolvedValue({});
    repo.assignDriver.mockResolvedValue({ id: 'd1', status: 'accepted' });
    await assignDriver('d1', 'drv');
    expect(orderSvc.changeOrderStatus).toHaveBeenCalledWith(
      'o1',
      'ASSIGNED',
      expect.objectContaining({ role: 'driver', actorId: 'drv' }),
    );
  });

  test('a delivery that is not waiting cannot be taken twice', async () => {
    repo.findById.mockResolvedValue({ id: 'd1', order_id: 'o1', status: 'accepted' });
    await expect(assignDriver('d1', 'drv2')).rejects.toThrow(/already taken/i);
    expect(orderSvc.changeOrderStatus).not.toHaveBeenCalled();
  });

  test("a driver cannot update another driver's delivery", async () => {
    repo.findById.mockResolvedValue({
      id: 'd1',
      order_id: 'o1',
      driver_id: 'drv',
      status: 'accepted',
    });
    await expect(updateStatus('d1', 'picked_up', { actorId: 'drv2' })).rejects.toThrow(
      /another driver/,
    );
    expect(orderSvc.changeOrderStatus).not.toHaveBeenCalled();
    expect(repo.updateStatus).not.toHaveBeenCalled();
  });

  test('delivered -> DELIVERED; replay on an order already there is a no-op, not an error', async () => {
    repo.findById.mockResolvedValue({
      id: 'd1',
      order_id: 'o1',
      driver_id: 'drv',
      status: 'delivering',
    });
    repo.updateStatus.mockResolvedValue({ id: 'd1', status: 'delivered' });
    orderSvc.getOrderDetail.mockResolvedValue({ status: 'PICKED_UP' });
    await updateStatus('d1', 'delivered', { actorId: 'drv' });
    expect(orderSvc.changeOrderStatus).toHaveBeenCalledWith(
      'o1',
      'DELIVERED',
      expect.objectContaining({ role: 'driver' }),
    );

    orderSvc.changeOrderStatus.mockClear();
    orderSvc.getOrderDetail.mockResolvedValue({ status: 'DELIVERED' });
    await updateStatus('d1', 'delivered', { actorId: 'drv' });
    expect(orderSvc.changeOrderStatus).not.toHaveBeenCalled();
  });
});
