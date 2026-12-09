import { Router } from 'express';
import { authenticate, authorize } from '@foodiego/shared-auth';
import redis from '../../config/redis.js';
import { OrderService } from '../order/services/order.service.js';
import { OrderRepository } from '../order/repositories/order.repository.js';
import { RideService } from './ride.service.js';

export function createRideRouter(
  service = new RideService({
    redis,
    orderService: new OrderService(),
    orderRepository: new OrderRepository(),
  }),
) {
  const router = Router();
  router.use(authenticate, authorize('customer'));

  const run =
    (fn, status = 200) =>
    async (req, res, next) => {
      try {
        const out = await fn(req);
        res.status(status).json(status === 201 ? { success: true, data: out } : out);
      } catch (err) {
        if (err.quote) {
          return res
            .status(err.statusCode)
            .json({ success: false, code: err.code, message: err.message, quote: err.quote });
        }
        next(err);
      }
    };

  router.post(
    '/quote',
    run((req) => service.quote(req.user.id, req.body || {})),
  );
  router.post(
    '/',
    run((req) => service.createRide(req.user.id, req.body || {}), 201),
  );
  return router;
}

export default createRideRouter;
