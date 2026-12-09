import crypto from 'crypto';
import { Router } from 'express';
import { requireSecret } from '@foodiego/shared-auth';
import { OrderService } from '../modules/order/services/order.service.js';

export const DEFAULT_INTERNAL_TOKEN = 'dev-only-internal-token';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const digest = (v) => crypto.createHash('sha256').update(String(v)).digest();
const bad = (code, message) => ({ statusCode: 400, code, message });

/** Service-to-service API (chat-review, realtime-gateway, dispatch-service). Not exposed through the gateway. */
export function createInternalRouter(orderService = new OrderService()) {
  // Throws at startup in production when the token is missing/default.
  const token = requireSecret(process.env.INTERNAL_SERVICE_TOKEN, DEFAULT_INTERNAL_TOKEN);
  const router = Router();

  router.use((req, res, next) => {
    const given = req.headers['x-internal-token'];
    if (typeof given !== 'string' || !crypto.timingSafeEqual(digest(given), digest(token))) {
      return res.status(401).json({ success: false, message: 'Invalid internal token' });
    }
    return next();
  });

  router.get('/orders/:orderId', async (req, res, next) => {
    try {
      const { orderId } = req.params;
      const order = UUID.test(orderId) ? await orderService.getInternalOrder(orderId) : null;
      if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
      return res.json(order);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/orders/:orderId/participants', async (req, res, next) => {
    try {
      const { orderId } = req.params;
      const p = UUID.test(orderId) ? await orderService.getParticipants(orderId) : null;
      if (!p) return res.status(404).json({ success: false, message: 'Order not found' });
      return res.json(p);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/dispatch/searching', async (_req, res, next) => {
    try {
      res.json(await orderService.listSearching());
    } catch (err) {
      next(err);
    }
  });

  // Fenced dispatch writes: body carries the dispatcher's fencing token.
  const write = (method, check) => async (req, res, next) => {
    try {
      if (!UUID.test(req.params.orderId)) throw bad('INVALID_ORDER_ID', 'Invalid order id');
      const body = req.body || {};
      if (check && !check(body)) throw bad('INVALID_BODY', 'Missing or invalid fields');
      const data = await orderService[method](req.params.orderId, body);
      res.json({ data });
    } catch (err) {
      next(err);
    }
  };
  const token_ = (b) => Number.isFinite(Number(b.fencingToken)) && b.fencingToken !== null;
  router.post(
    '/orders/:orderId/assign',
    write(
      'dispatchAssign',
      (b) => typeof b.driverId === 'string' && UUID.test(b.driverId) && token_(b),
    ),
  );
  router.post('/orders/:orderId/fail', write('dispatchFail', token_));
  router.post('/orders/:orderId/requeue', write('dispatchRequeue', token_));
  router.post('/orders/:orderId/flag-stuck', write('flagStuck'));

  // Same {success:false, code, message} shape as the app-level handler.
  router.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({
      success: false,
      ...(err.code ? { code: err.code } : {}),
      message: err.message,
    });
  });

  return router;
}
