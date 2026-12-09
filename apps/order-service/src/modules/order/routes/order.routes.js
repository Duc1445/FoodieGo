import { Router } from 'express';
import { OrderController } from '../controllers/order.controller.js';
import { authenticate, authorize } from '@foodiego/shared-auth';

const router = Router();
const controller = new OrderController();

router.use(authenticate);

router.get('/', controller.getUserOrders.bind(controller));
router.get(
  '/merchant',
  authorize('merchant', 'admin'),
  controller.getMerchantOrders.bind(controller),
);
router.get(
  '/merchant/stats',
  authorize('merchant', 'admin'),
  controller.getMerchantStats.bind(controller),
);
router.get('/:id', controller.getOrderDetail.bind(controller));
router.post(
  '/:id/merchant-accept',
  authorize('merchant', 'admin'),
  controller.merchantAccept.bind(controller),
);
router.post(
  '/:id/merchant-reject',
  authorize('merchant', 'admin'),
  controller.merchantReject.bind(controller),
);
router.post('/:id/driver-status', authorize('driver'), controller.driverStatus.bind(controller));
router.post('/:id/cancel', authorize('customer'), controller.cancelOrder.bind(controller));
router.patch(
  '/:id/status',
  authorize('customer', 'merchant', 'admin'),
  controller.updateOrderStatus.bind(controller),
);

export default router;
