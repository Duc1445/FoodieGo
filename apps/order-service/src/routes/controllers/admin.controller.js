import { OrderRepository } from '../../modules/order/repositories/order.repository.js';

import { OrderService } from '../../modules/order/services/order.service.js';

const orderRepo = new OrderRepository();
const orderService = new OrderService();

export const getAllOrders = async (req, res, next) => {
  try {
    const { status, page = 1, limit = 50 } = req.query;
    const orders = await orderRepo.getAllOrders({
      status,
      page: parseInt(page),
      limit: parseInt(limit),
    });
    res.json({ success: true, data: orders });
  } catch (err) {
    next(err);
  }
};

export const getOrderDetails = async (req, res, next) => {
  try {
    const orderId = req.params.id;
    const order = await orderRepo.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }
    res.json({ success: true, data: order });
  } catch (err) {
    next(err);
  }
};

export const getStats = async (req, res, next) => {
  try {
    const stats = await orderRepo.getAdminStats();
    res.json({ success: true, data: stats });
  } catch (err) {
    next(err);
  }
};

export const resolveOrder = async (req, res, next) => {
  try {
    const data = await orderService.resolveStuck(req.params.id, req.body || {}, req.user.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
