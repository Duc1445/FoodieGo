import * as deliveryRepository from '../repositories/delivery.repository.js';
import { OrderService } from '../../order/services/order.service.js';
import { OrderStatus } from '../../checkout/state/order.state.js';
import { AuthorizationError, ConflictError } from '@foodiego/core';
import { logger } from '../../../config/logger.js';
import { incDeliverySyncFailure } from '../../../config/metrics.js';

const orderService = new OrderService();

/**
 * R9: move the order to `target`; a failure is logged, counted and re-thrown
 * (never swallowed), so the driver's request fails instead of silently diverging.
 * `idempotent` lets a replay on an order already at `target` pass.
 */
async function syncOrder(orderId, target, context, idempotent = true) {
  try {
    if (idempotent) {
      const order = await orderService.getOrderDetail(orderId, null);
      if (order.status === target) return;
    }
    await orderService.changeOrderStatus(orderId, target, context);
  } catch (err) {
    logger.error({ err, orderId, target }, 'Order status sync failed for delivery transition');
    incDeliverySyncFailure(target);
    throw err;
  }
}

export const findByOrderId = async (orderId) => {
  return await deliveryRepository.findByOrderId(orderId);
};

export const assignDriver = async (deliveryId, driverId) => {
  const current = await deliveryRepository.findById(deliveryId);
  if (!current) return null;
  if (current.status !== 'waiting') throw new ConflictError('Delivery already taken');
  await syncOrder(
    current.order_id,
    OrderStatus.ASSIGNED,
    { role: 'driver', actorId: driverId, actionType: 'DRIVER_ACCEPT' },
    false,
  );
  const delivery = await deliveryRepository.assignDriver(deliveryId, driverId);
  if (!delivery) throw new ConflictError('Delivery already taken');
  return delivery;
};

const ORDER_TARGET = {
  picked_up: OrderStatus.PICKED_UP,
  delivering: OrderStatus.PICKED_UP,
  delivered: OrderStatus.DELIVERED,
};

export const updateStatus = async (deliveryId, status, context = {}) => {
  const current = await deliveryRepository.findById(deliveryId);
  if (!current) return null;
  if (current.driver_id !== context.actorId) {
    throw new AuthorizationError('This delivery belongs to another driver');
  }
  const target = ORDER_TARGET[status];
  if (target) await syncOrder(current.order_id, target, { ...context, role: 'driver' });
  return await deliveryRepository.updateStatus(deliveryId, status);
};

export const listDeliveries = async ({
  status,
  orderId,
  driverId,
  page = 1,
  limit = 10,
  sort = 'created_at',
}) => {
  const offset = (Math.max(1, page) - 1) * limit;
  return await deliveryRepository.listDeliveries({
    status,
    orderId,
    driverId,
    limit,
    offset,
    sort,
  });
};

export const getDriverStats = async (driverId) => {
  return await deliveryRepository.getDriverStats(driverId);
};
