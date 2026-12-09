import crypto from 'node:crypto';
import { ACCOUNTS, SEEDED_IDS } from './config.mjs';
import { loginAccount } from './auth.mjs';
import { gw, unwrap, waitFor } from './http.mjs';
import {
  acceptOffer,
  adminToken,
  driverOnlineAt,
  driverStatus,
  getOrderRaw,
  releaseDriverFromStaleOrder,
  onlyDriverOnline,
  setBots,
  waitForOffer,
} from './live.mjs';

export function normalizeOrder(rawOrder) {
  if (!rawOrder || typeof rawOrder !== 'object') return null;
  const o = unwrap(rawOrder);
  if (!o || typeof o !== 'object') return null;
  const status = String(o.status || o.state || '').toUpperCase();
  return {
    ...o,
    id: o.id || o.orderId,
    orderId: o.orderId || o.id,
    status,
    state: status,
    customerId: o.customerId || o.customer_id || o.userId || o.user_id,
    restaurantId: o.restaurantId || o.restaurant_id,
    driverId: o.driverId || o.driver_id || o.assignedDriverId || o.assigned_driver_id || null,
    paymentStatus: o.paymentStatus || o.payment_status || null,
    inventoryStatus: o.inventoryStatus || o.inventory_status || null,
    merchantAcceptedAt: o.merchantAcceptedAt || o.merchant_accepted_at || null,
    failureReason: o.failureReason || o.failure_reason || null,
    history: Array.isArray(o.history) ? o.history : [],
  };
}

export function normalizePayment(rawPayment) {
  if (!rawPayment || typeof rawPayment !== 'object') return null;
  const p = unwrap(rawPayment);
  if (!p || typeof p !== 'object') return null;
  const status = String(p.status || p.paymentStatus || '').toUpperCase();
  return {
    ...p,
    status,
  };
}

export async function discoverCatalog() {
  const restRes = await gw('GET', '/api/v1/restaurants');
  if (restRes.status !== 200) {
    throw new Error(`Failed to fetch restaurants: status=${restRes.status} body=${restRes.text}`);
  }
  const restaurants = unwrap(restRes.data) || [];
  const preferredRestaurant =
    restaurants.find((r) => r.id === SEEDED_IDS.RESTAURANT_1) || restaurants[0];
  if (!preferredRestaurant) {
    throw new Error('No seeded restaurants found via GET /api/v1/restaurants');
  }

  let menuItems = [];
  const menuRes = await gw('GET', `/api/v1/restaurants/${preferredRestaurant.id}/menu`);
  if (menuRes.status === 200) {
    const categories = unwrap(menuRes.data) || [];
    for (const entry of categories) {
      if (Array.isArray(entry.items)) {
        menuItems.push(...entry.items);
      } else if (entry.id && entry.name) {
        menuItems.push(entry);
      }
    }
  }
  if (!menuItems.length) {
    const flatMenuRes = await gw('GET', `/api/v1/menus?restaurantId=${preferredRestaurant.id}`);
    if (flatMenuRes.status === 200) {
      menuItems = unwrap(flatMenuRes.data) || [];
    }
  }

  const primaryItem =
    menuItems.find((item) => item.id === SEEDED_IDS.MENU_ITEM_1) ||
    menuItems.find((item) => item.is_available !== false && item.status !== 'OUT_OF_STOCK') ||
    menuItems[0];

  if (!primaryItem) {
    throw new Error(`No menu items found for restaurant ${preferredRestaurant.id}`);
  }

  const secondaryItem =
    menuItems.find((item) => item.id !== primaryItem.id && item.is_available !== false) ||
    primaryItem;

  return {
    restaurants,
    restaurant: preferredRestaurant,
    menuItems,
    primaryItem,
    secondaryItem,
  };
}

export async function getDefaultAddressId(token, userId = ACCOUNTS.customer1.id) {
  const res = await gw('GET', `/api/v1/users/${userId}/addresses`, { token });
  if (res.status === 200) {
    const list = unwrap(res.data) || [];
    const def = list.find((a) => a.isDefault || a.is_default) || list[0];
    if (def?.id) return def.id;
  }
  return ACCOUNTS.customer1.addressId;
}

export async function clearCart(token) {
  return gw('DELETE', '/api/v1/cart', { token });
}

export async function addToCartAndCheckout(
  token,
  {
    menuItemId,
    quantity = 1,
    extraItems = [],
    addressId,
    paymentMethod = 'CARD',
    idempotencyKey = crypto.randomUUID(),
    voucherCode,
    extraBody = {},
    headers = {},
  } = {}
) {
  const itemId = menuItemId || SEEDED_IDS.MENU_ITEM_1;
  const resolvedAddressId = addressId || (await getDefaultAddressId(token));

  await clearCart(token);

  const itemsToAdd = [{ menu_item_id: itemId, quantity }, ...extraItems];
  for (const item of itemsToAdd) {
    const putRes = await gw('PUT', '/api/v1/cart/items', {
      token,
      body: { menu_item_id: item.menu_item_id || item.menuItemId, quantity: item.quantity ?? 1 },
    });
    if (putRes.status >= 400 && putRes.status !== 404) {
      return {
        status: putRes.status,
        res: putRes,
        orderId: null,
        statusValue: null,
        raw: putRes.data,
        cartError: true,
      };
    }
  }

  const cartRes = await gw('GET', '/api/v1/cart', { token });
  const cartData = unwrap(cartRes.data) || {};
  const cartVersion = cartData.version ?? cartData.cartVersion ?? 1;

  const checkoutHeaders = { ...headers };
  if (idempotencyKey) {
    checkoutHeaders['Idempotency-Key'] = idempotencyKey;
  }

  let res = await gw('POST', '/api/v1/orders/checkout', {
    token,
    headers: checkoutHeaders,
    body: {
      cartVersion,
      addressId: resolvedAddressId,
      paymentMethod,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      ...(voucherCode ? { voucherCode } : {}),
      ...extraBody,
    },
  });

  if (res.status === 404) {
    res = await gw('POST', '/api/v1/orders', {
      token,
      headers: checkoutHeaders,
      body: {
        cityId: 'danang',
        addressId: resolvedAddressId,
        items: itemsToAdd.map((it) => ({
          sku: it.menu_item_id || it.menuItemId,
          menuItemId: it.menu_item_id || it.menuItemId,
          qty: it.quantity ?? 1,
          quantity: it.quantity ?? 1,
        })),
        paymentMethod,
        ...(voucherCode ? { voucherCode } : {}),
        ...extraBody,
      },
    });
  }

  const data = unwrap(res.data);
  const orderId = data?.orderId || data?.id || res.data?.order?.orderId || res.data?.order?.id || null;
  const statusValue = data?.status || data?.state || res.data?.order?.status || res.data?.order?.state || null;

  return {
    status: res.status,
    res,
    orderId,
    statusValue,
    cartVersion,
    raw: res.data,
  };
}

export async function getOrder(token, orderId) {
  const res = await gw('GET', `/api/v1/orders/${orderId}`, { token });
  return {
    res,
    order: res.status === 200 ? normalizeOrder(res.data) : null,
  };
}

export async function waitForOrderStatus(
  token,
  orderId,
  targetStatuses,
  { timeoutMs = 15_000, intervalMs = 150 } = {}
) {
  const targets = new Set(
    (Array.isArray(targetStatuses) ? targetStatuses : [targetStatuses]).map((s) => s.toUpperCase())
  );
  return waitFor(
    async () => {
      const { res, order } = await getOrder(token, orderId);
      if (res.status !== 200 || !order) return false;
      if (targets.has(order.status)) return order;
      return false;
    },
    { timeoutMs, intervalMs, label: `order ${orderId} in [${[...targets].join(', ')}]` }
  );
}

/** Order sits in CREATED with payment AUTHORIZED + stock RESERVED (COD/cash: stock only), waiting for the restaurant. */
export async function waitForReady(token, orderId, { cod = false, timeoutMs = 20_000 } = {}) {
  return waitFor(
    async () => {
      const { res, order } = await getOrder(token, orderId);
      if (res.status !== 200 || !order) return false;
      if (order.status !== 'CREATED') return false;
      if (order.inventoryStatus !== 'RESERVED') return false;
      if (!cod && order.paymentStatus !== 'AUTHORIZED') return false;
      return order;
    },
    { timeoutMs, intervalMs: 150, label: `order ${orderId} ready (CREATED/AUTHORIZED/RESERVED)` }
  );
}

/** POST merchant-accept; returns the raw gateway response. */
export function merchantAccept(token, orderId) {
  return gw('POST', `/api/v1/orders/${orderId}/merchant-accept`, { token, body: {} });
}

export function merchantReject(token, orderId, reason) {
  return gw('POST', `/api/v1/orders/${orderId}/merchant-reject`, {
    token,
    body: reason ? { reason } : {},
  });
}

/** Session key of the merchant who owns the restaurant (admin when none matches). */
export function merchantKeyFor(restaurantId) {
  return (
    ['merchant1', 'merchant2'].find((k) => ACCOUNTS[k].restaurantId === restaurantId) || 'admin'
  );
}

/** waitForReady -> accept as the owning merchant -> wait SEARCHING_DRIVER. */
export async function acceptAndSearch(customerToken, orderId, { cod = false } = {}) {
  const ready = await waitForReady(customerToken, orderId, { cod });
  const merchant = await loginAccount(merchantKeyFor(ready.restaurantId));
  const res = await merchantAccept(merchant.token, orderId);
  if (res.status !== 200) {
    throw new Error(`merchant-accept failed: status=${res.status} body=${res.text}`);
  }
  return waitForOrderStatus(customerToken, orderId, 'SEARCHING_DRIVER', { timeoutMs: 15_000 });
}

export async function getPayment(token, orderId) {
  const res = await gw('GET', `/api/v1/payments/${orderId}`, { token });
  return {
    res,
    payment: res.status === 200 ? normalizePayment(res.data) : null,
  };
}

export async function waitForPaymentStatus(
  token,
  orderId,
  targetStatuses,
  { timeoutMs = 15_000, intervalMs = 150 } = {}
) {
  const targets = new Set(
    (Array.isArray(targetStatuses) ? targetStatuses : [targetStatuses]).map((s) => s.toUpperCase())
  );
  return waitFor(
    async () => {
      const { res, payment } = await getPayment(token, orderId);
      if (res.status !== 200 || !payment) return false;
      if (targets.has(payment.status)) return payment;
      return false;
    },
    { timeoutMs, intervalMs, label: `payment for ${orderId} in [${[...targets].join(', ')}]` }
  );
}

export async function cancelOrder(token, orderId, { body = {}, headers = {} } = {}) {
  let res = await gw('POST', `/api/v1/orders/${orderId}/cancel`, {
    token,
    body,
    headers,
  });
  if (res.status === 404) {
    res = await gw('POST', `/api/v1/orders/${orderId}/transition`, {
      token,
      body: { toState: 'CANCELLED', ...body },
      headers,
    });
  }
  return res;
}

export async function transitionOrder(token, orderId, toState, { body = {}, headers = {} } = {}) {
  let res = await gw('POST', `/api/v1/orders/${orderId}/transition`, {
    token,
    body: { toState, ...body },
    headers,
  });
  if (res.status === 404) {
    res = await gw('PATCH', `/api/v1/orders/${orderId}/status`, {
      token,
      body: { status: toState, ...body },
      headers,
    });
  }
  return res;
}

// ---- driver flow (v2 live dispatch) ----------------------------------------------------
// The self-accept queue is gone (PATCH /delivery/:id/accept -> 410 SELF_ACCEPT_REMOVED).
// A driver goes online at the pickup point, waits for the dispatch offer, accepts it, then
// moves the order with POST /orders/:id/driver-status. The old helper names are kept so the
// legacy suites keep reading the same; "delivery.id" is now simply the order id.

let botsCleared = false;
async function ensureNoBots() {
  if (botsCleared) return;
  botsCleared = true;
  try {
    await setBots(await adminToken(), 'danang', 0);
  } catch {
    // demo endpoints off (DEMO_MODE=false): there are no bots to keep out of the way
  }
}

export async function acceptDeliveryForOrder(driverToken, orderId) {
  await ensureNoBots();
  let key = null;
  for (const k of ['driver1', 'driver2', 'driver3']) {
    if ((await loginAccount(k)).token === driverToken) key = k;
  }
  const order = await getOrderRaw(await adminToken(), orderId);
  const pickup = order?.pickup;
  if (!pickup) throw new Error(`order ${orderId} has no pickup point: ${JSON.stringify(order)}`);
  if (key) await onlyDriverOnline(key);
  await releaseDriverFromStaleOrder(driverToken);
  await driverOnlineAt(driverToken, pickup.lat, pickup.lng);
  await waitForOffer(driverToken, orderId, 25_000, pickup);
  const acceptRes = await acceptOffer(driverToken, orderId);
  return { delivery: { id: orderId, orderId }, acceptRes };
}

const DRIVER_STATUS = { picked_up: 'PICKED_UP', delivering: 'PICKED_UP', delivered: 'DELIVERED' };

/** deliveryId is the order id. Kept under the old name for the legacy suites. */
export async function updateDeliveryStatus(driverToken, deliveryId, status) {
  return driverStatus(driverToken, deliveryId, DRIVER_STATUS[status] || String(status).toUpperCase());
}

export async function advanceOrderToDelivered({ customerToken, driverToken, orderId, cod = false }) {
  await acceptAndSearch(customerToken, orderId, { cod });
  const { delivery, acceptRes } = await acceptDeliveryForOrder(driverToken, orderId);
  if (acceptRes.status >= 400) {
    throw new Error(`Driver accept failed: status=${acceptRes.status} body=${acceptRes.text}`);
  }
  await waitForOrderStatus(customerToken, orderId, 'ASSIGNED', { timeoutMs: 10_000 });

  const pickupRes = await driverStatus(driverToken, orderId, 'PICKED_UP');
  if (pickupRes.status >= 400) {
    throw new Error(`Driver pickup failed: status=${pickupRes.status} body=${pickupRes.text}`);
  }
  await waitForOrderStatus(customerToken, orderId, 'PICKED_UP', { timeoutMs: 10_000 });

  const deliverRes = await driverStatus(driverToken, orderId, 'DELIVERED');
  if (deliverRes.status >= 400) {
    throw new Error(`Driver deliver failed: status=${deliverRes.status} body=${deliverRes.text}`);
  }
  const deliveredOrder = await waitForOrderStatus(customerToken, orderId, 'DELIVERED', { timeoutMs: 10_000 });
  return { delivery, order: deliveredOrder };
}

export async function createAndDeliverOrder({
  customerKey = 'customer1',
  driverKey = 'driver1',
  menuItemId,
  paymentMethod = 'CARD',
} = {}) {
  const customerSession = await loginAccount(customerKey);
  const driverSession = await loginAccount(driverKey);
  const catalog = await discoverCatalog();
  const targetItemId = menuItemId || catalog.primaryItem.id;

  const checkout = await addToCartAndCheckout(customerSession.token, {
    menuItemId: targetItemId,
    quantity: 1,
    addressId: ACCOUNTS[customerKey]?.addressId,
    paymentMethod,
  });
  if (checkout.status !== 201 || !checkout.orderId) {
    throw new Error(`Checkout failed: status=${checkout.status} body=${JSON.stringify(checkout.raw)}`);
  }

  const { delivery, order } = await advanceOrderToDelivered({
    customerToken: customerSession.token,
    driverToken: driverSession.token,
    orderId: checkout.orderId,
    cod: ['COD', 'CASH'].includes(String(paymentMethod).toUpperCase()),
  });

  return {
    customerSession,
    driverSession,
    catalog,
    orderId: checkout.orderId,
    delivery,
    order,
  };
}
