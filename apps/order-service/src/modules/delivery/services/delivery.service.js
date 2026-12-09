import * as deliveryRepository from '../repositories/delivery.repository.js';
import { OrderService } from '../../order/services/order.service.js';
import { OrderStatus } from '../../checkout/state/order.state.js';
import { AuthorizationError } from '@foodiego/core';
import { logger } from '../../../config/logger.js';
import { incDeliverySyncFailure } from '../../../config/metrics.js';

const orderService = new OrderService();

/**
 * R9: move the order to `target` as its assigned driver; a failure is logged, counted and
 * re-thrown (never swallowed). A replay on an order already at `target` passes.
 */
async function syncOrder(orderId, target, driverId) {
  try {
    await orderService.driverStatus(orderId, driverId, target);
  } catch (err) {
    logger.error({ err, orderId, target }, 'Order status sync failed for delivery transition');
    incDeliverySyncFailure(target);
    throw err;
  }
}

export const findByOrderId = async (orderId) => {
  return await deliveryRepository.findByOrderId(orderId);
};

const ORDER_TARGET = {
  picked_up: OrderStatus.PICKED_UP,
  delivering: OrderStatus.PICKED_UP,
  delivered: OrderStatus.DELIVERED,
};

export const updateStatus = async (deliveryId, status, context = {}) => {
  const current = await deliveryRepository.findById(deliveryId);
  if (!current) return null;
  if (!current.driver_id || current.driver_id !== context.actorId) {
    throw new AuthorizationError('This delivery belongs to another driver');
  }
  const target = ORDER_TARGET[status];
  if (target) await syncOrder(current.order_id, target, context.actorId);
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
