import { Router } from 'express';
import { CheckoutController } from '../controllers/checkout.controller.js';
import { authenticate, authorize } from '@foodiego/shared-auth';

const router = Router();
const controller = new CheckoutController();

router.use(authenticate);

router.post('/checkout', authorize('customer'), controller.processCheckout.bind(controller));

export default router;
