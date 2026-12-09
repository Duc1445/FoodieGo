import { CartService } from '../services/cart.service.js';
import { successResponse } from '@foodiego/core';
import redis from '../../../config/redis.js';
import { httpError } from '../../../config/http-error.js';
import { CheckoutRepository } from '../../checkout/repositories/checkout.repository.js';
import { RestaurantGateway } from '../gateways/restaurant.gateway.js';
import { deliveryFeeFor } from '../../pricing/delivery-fee.js';

const cartService = new CartService();

const checkoutRepo = new CheckoutRepository();
const restaurantGateway = new RestaurantGateway();

export class CartController {
  /** Delivery fee preview for the cart's restaurant and one of the user's addresses. */
  async deliveryQuote(req, res, next) {
    try {
      const traceId = req.headers['x-trace-id'] || 'trace-mock';
      const cart = await cartService.getCart(req.user.id, traceId);
      if (!cart?.restaurant_id) throw httpError(400, 'CART_EMPTY', 'Cart is empty');
      const address = req.query.addressId
        ? await checkoutRepo.getAddress(req.user.id, req.query.addressId)
        : null;
      const restaurant = await restaurantGateway.getRestaurantById(cart.restaurant_id, traceId);
      const t = await deliveryFeeFor({ restaurant, address, redis });
      const { distanceM, deliveryFee, surgeMultiplier, cityId } = t;
      return res.json({ distanceM, deliveryFee, surgeMultiplier, cityId });
    } catch (error) {
      next(error);
    }
  }

  async getCart(req, res, next) {
    try {
      const userId = req.user.id;
      const traceId = req.headers['x-trace-id'] || 'trace-mock';
      const cart = await cartService.getCart(userId, traceId);
      return successResponse(res, cart, 'Cart retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async addItem(req, res, next) {
    try {
      const userId = req.user?.id;
      console.log('--- ADD ITEM: userId ---', userId, req.user);
      const traceId = req.headers['x-trace-id'] || 'trace-mock';
      const { menu_item_id, quantity } = req.body;
      const cart = await cartService.addItem(userId, menu_item_id, quantity, traceId);
      return successResponse(res, cart, 'Item added to cart', 201);
    } catch (error) {
      next(error);
    }
  }

  async updateItemQuantity(req, res, next) {
    try {
      const userId = req.user.id;
      const traceId = req.headers['x-trace-id'] || 'trace-mock';
      const { id: menu_item_id } = req.params;
      const { quantity } = req.body;
      const cart = await cartService.updateItemQuantity(userId, menu_item_id, quantity, traceId);
      return successResponse(res, cart, 'Cart item updated');
    } catch (error) {
      next(error);
    }
  }

  async removeItem(req, res, next) {
    try {
      const userId = req.user.id;
      const traceId = req.headers['x-trace-id'] || 'trace-mock';
      const { id: menu_item_id } = req.params;
      const cart = await cartService.removeItem(userId, menu_item_id, traceId);
      return successResponse(res, cart, 'Item removed from cart');
    } catch (error) {
      next(error);
    }
  }

  async clearCart(req, res, next) {
    try {
      const userId = req.user.id;
      const traceId = req.headers['x-trace-id'] || 'trace-mock';
      await cartService.clearCart(userId, traceId);
      return successResponse(res, null, 'Cart cleared');
    } catch (error) {
      next(error);
    }
  }
}
