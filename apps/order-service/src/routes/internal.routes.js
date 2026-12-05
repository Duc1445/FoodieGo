import crypto from 'crypto';
import { Router } from 'express';
import { requireSecret } from '@foodiego/shared-auth';
import { OrderService } from '../modules/order/services/order.service.js';

export const DEFAULT_INTERNAL_TOKEN = 'dev-only-internal-token';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const digest = (v) => crypto.createHash('sha256').update(String(v)).digest();

/** Service-to-service lookup used by chat-review-service. Not exposed through the gateway. */
export function createInternalRouter(orderService = new OrderService()) {
  // Throws at startup in production when the token is missing/default.
  const token = requireSecret(process.env.INTERNAL_SERVICE_TOKEN, DEFAULT_INTERNAL_TOKEN);
  const router = Router();

  router.get('/orders/:orderId', async (req, res, next) => {
    try {
      const given = req.headers['x-internal-token'];
      if (typeof given !== 'string' || !crypto.timingSafeEqual(digest(given), digest(token))) {
        return res.status(401).json({ success: false, message: 'Invalid internal token' });
      }
      const { orderId } = req.params;
      const order = UUID.test(orderId) ? await orderService.getInternalOrder(orderId) : null;
      if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
      return res.json(order);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
