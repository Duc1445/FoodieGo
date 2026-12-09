import { CheckoutRepository } from '../repositories/checkout.repository.js';
import { CartService } from '../../cart/services/cart.service.js';
import { RestaurantGateway } from '../../cart/gateways/restaurant.gateway.js';
import { PricingService } from '../../pricing/pricing.service.js';
import { OrderStatus } from '../state/order.state.js';
import { ValidationError, ConflictError } from '@foodiego/core';
import promotionService from '../../../services/promotion.service.js';
import redis from '../../../config/redis.js';
import { deliveryFeeFor } from '../../pricing/delivery-fee.js';

const checkoutRepo = new CheckoutRepository();
const cartService = new CartService();
const restaurantGateway = new RestaurantGateway();
const pricingService = new PricingService();

export class CheckoutService {
  async processCheckout(userId, payload, traceId) {
    const { cartVersion, idempotencyKey, addressId, paymentMethod } = payload;

    // 0. Retry of a finished checkout: the cart is already cleared, so answer from the stored order.
    const previous = await checkoutRepo.findCompletedCheckout(userId, payload);
    if (previous) return previous;

    // 1. Fetch Cart
    const cart = await cartService.getCart(userId, traceId);
    if (!cart || cart.items.length === 0) {
      throw new ValidationError('Cart is empty');
    }

    // 2. Validate Cart Version (Optimistic Locking)
    if (cart.version !== cartVersion) {
      throw new ConflictError('Cart has been modified. Please review your cart again.');
    }

    // 3. Fetch Full Menu from Restaurant (Gateway)
    const menuItems = await restaurantGateway.getRestaurantMenu(cart.restaurant_id, traceId);

    // 4. Validate Prices, Stock, Availability
    const orderItemsSnapshot = [];
    for (const cartItem of cart.items) {
      const menuData = menuItems.find((m) => m.id === cartItem.menu_item_id);
      if (!menuData) {
        throw new ValidationError(`Item ${cartItem.menu_item_id} is no longer available`);
      }
      if (!menuData.availability) {
        throw new ValidationError(`Item ${menuData.name} is out of stock or unavailable`);
      }

      orderItemsSnapshot.push({
        menuItemId: menuData.id,
        quantity: cartItem.quantity,
        itemName: menuData.name,
        itemPrice: menuData.price,
        priceVersion: menuData.priceVersion,
      });
    }

    // 5. Run Pricing Pipeline
    const restaurantDetails = await restaurantGateway.getRestaurantById(
      cart.restaurant_id,
      traceId,
    );
    // Delivery fee: OSM road distance x city tariff x surge. The pricing pipeline then applies
    // the free-delivery threshold, so promotions keep working as before.
    const address = addressId ? await checkoutRepo.getAddress(userId, addressId) : null;
    const trip = await deliveryFeeFor({ restaurant: restaurantDetails, address, redis });
    const pricingContext = pricingService.calculatePricing(
      cart.items,
      menuItems,
      { id: cart.restaurant_id, delivery_fee: trip.deliveryFee },
      { id: addressId },
    );

    const voucherCodes = payload.voucherCodes || (payload.voucherCode ? [payload.voucherCode] : []);

    let validatedPromotions = [];
    if (voucherCodes.length > 0) {
      const validation = await promotionService.validateMultipleVouchers(
        voucherCodes,
        userId,
        pricingContext.subtotal,
        cart.restaurant_id,
      );
      if (!validation.valid) {
        throw new ValidationError(validation.reason || 'Invalid voucher(s)');
      }
      pricingContext.discount = validation.discountAmount;
      pricingContext.total = Math.round(
        pricingContext.subtotal -
          pricingContext.discount +
          pricingContext.deliveryFee +
          pricingContext.tax,
      );

      validatedPromotions = validation.promotions;
    }

    // 6. Every order starts CREATED; it waits there for stock, payment and the restaurant.
    const initialStatus = OrderStatus.CREATED;

    const orderData = {
      userId,
      restaurantId: cart.restaurant_id,
      status: initialStatus,
      subtotal: pricingContext.subtotal,
      deliveryFee: pricingContext.deliveryFee,
      tax: pricingContext.tax,
      discount: pricingContext.discount,
      total: pricingContext.total,
      currency: 'VND',
      paymentMethod,
      addressId,
      idempotencyKey,
      cityId: trip.cityId,
      pickup: trip.pickup,
      dropoff: trip.dropoff,
      distanceM: trip.distanceM,
      surgeMultiplier: trip.surgeMultiplier,
    };

    // 7. Execute transaction: order creation + outbox event emission
    const orderId = await checkoutRepo.createOrderWithOutbox(
      orderData,
      orderItemsSnapshot,
      {
        eventType: 'ReserveInventoryCommand',
        payload: {
          restaurantId: cart.restaurant_id,
          items: orderItemsSnapshot.map((item) => ({
            sku: item.menuItemId,
            qty: item.quantity,
          })),
        },
      },
      payload,
      validatedPromotions,
    );

    // 8. Clear Cart after successful checkout
    await cartService.clearCart(userId, traceId);

    return {
      orderId,
      status: initialStatus,
      total: pricingContext.total,
    };
  }
}
