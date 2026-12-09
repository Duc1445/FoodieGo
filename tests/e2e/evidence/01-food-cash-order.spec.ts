import { test, expect, loginUI, apiLogin, api, onlyDriver, driverAt, drive, ADMIN, CUSTOMER, DRIVER1, MERCHANT1, WEB_URL, RESTAURANT_1, DANANG, until, orderOf, sleep } from './lib';

// Flow 1: cash food order -> merchant accepts -> dispatch offers -> driver accepts -> pick up -> deliver, live map, chat, review.
test('flow 1: cash food order end to end with live map, chat and restaurant review', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await onlyDriver(adminTok, [DRIVER1]);
  const cust = await flow.actor('main');
  const merch = await flow.actor('merchant');
  const drv = await flow.actor('driver');

  // Customer: pick a dish, add to cart, checkout with cash.
  await loginUI(cust.page, 'customer', CUSTOMER);
  await cust.page.goto(`${WEB_URL}/restaurant/${RESTAURANT_1}`);
  await cust.page.locator('a[href^="/food/"]').first().waitFor({ timeout: 20_000 });
  await cust.shot('restaurant-menu');
  await cust.page.locator('a[href^="/food/"]').first().click();
  await cust.page.getByRole('button', { name: /Add to Cart/i }).click();
  await cust.page.goto(`${WEB_URL}/cart`);
  await cust.shot('cart');
  await cust.page.getByRole('button', { name: /Checkout/i }).first().click();
  await cust.page.waitForURL('**/checkout');
  await expect(cust.page.getByRole('radio', { name: /Default/ })).toBeChecked({ timeout: 20_000 });
  await cust.page.locator('input[name="payment"][value="cash"]').check();
  await cust.shot('checkout-cash');
  const [res] = await Promise.all([
    cust.page.waitForResponse((r) => /\/orders(\/checkout)?$/.test(r.url()) && r.request().method() === 'POST'),
    cust.page.getByRole('button', { name: /Place Order/i }).click(),
  ]);
  expect(res.status()).toBe(201);
  const j: any = await res.json();
  const orderId: string = j.data?.orderId || j.data?.id || j.orderId;
  await cust.page.goto(`${WEB_URL}/orders/${orderId}`);
  await expect(cust.page.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible();
  await cust.shot('order-created');

  // Merchant accepts in the UI.
  await loginUI(merch.page, 'merchant', MERCHANT1);
  await merch.page.goto(`${WEB_URL}/merchant/orders/${orderId}`);
  await merch.shot('merchant-order');
  await merch.page.getByTestId('merchant-accept').click();
  await expect(merch.page.getByText(/SEARCHING_DRIVER|Searching Driver/i).first()).toBeVisible();
  await merch.shot('merchant-accepted');
  await cust.page.reload();
  await expect(cust.page.getByText(/SEARCHING_DRIVER|Searching Driver/i).first()).toBeVisible();
  await cust.shot('searching-driver');

  // Driver stands at the restaurant, goes online; dispatch offers the order in the modal.
  const driverTok = await apiLogin(DRIVER1);
  const o = await orderOf(adminTok, orderId);
  const pickup = o.pickup;
  await driverAt(driverTok, pickup);
  await loginUI(drv.page, 'driver', 'driver1@foodiego.com');
  await drv.page.goto(`${WEB_URL}/driver`);
  const take = drv.page.getByRole('button', { name: /^Nhận$/ });
  await expect(take).toBeVisible({ timeout: 40_000 });
  await expect(drv.page.getByTestId('offer-countdown')).toBeVisible();
  await drv.shot('offer-modal-countdown');
  await take.click();
  await drv.page.waitForURL('**/driver/active');
  await drv.shot('accepted-active-deliveries');

  // Customer sees the driver moving on the live map.
  await cust.page.reload();
  await expect(cust.page.getByText(/ASSIGNED|Assigned/i).first()).toBeVisible();
  const map = until(async () => (await cust.page.getByTestId('order-live-map').count()) > 0 || null, 20_000, 500, 'live map');
  await map;
  await cust.shot('assigned-live-map-start');
  const dropoff = o.dropoff ?? { lat: pickup.lat + 0.006, lng: pickup.lng + 0.006 };
  const moving = drive(driverTok, pickup, { lat: pickup.lat + (dropoff.lat - pickup.lat) * 0.3, lng: pickup.lng + (dropoff.lng - pickup.lng) * 0.3 }, 10, 700);
  await sleep(3000);
  await cust.shot('live-map-driver-moving');
  await moving;

  // Pick up and chat.
  await drv.page.goto(`${WEB_URL}/driver/orders/${orderId}`);
  await drv.page.getByTestId('driver-pickup-button').click();
  await expect(drv.page.getByTestId('driver-deliver-button')).toBeVisible();
  await drv.shot('picked-up');
  const chatIn = cust.page.getByTestId('chat-input').or(cust.page.getByPlaceholder(/message|nhắn/i)).first();
  await cust.page.reload();
  await chatIn.fill('Cho minh xin them tuong ot nhe');
  await cust.page.getByTestId('chat-send').or(cust.page.getByRole('button', { name: /^(Send|Gửi)$/i })).first().click();
  await expect(cust.page.getByText('Cho minh xin them tuong ot nhe').first()).toBeVisible();
  await cust.shot('chat-customer-message');
  await drv.page.reload();
  const dIn = drv.page.getByTestId('chat-input').or(drv.page.getByPlaceholder(/message|nhắn/i)).first();
  await expect(drv.page.getByText('Cho minh xin them tuong ot nhe').first()).toBeVisible({ timeout: 20_000 });
  await dIn.fill('Da, toi dang tren duong den ban');
  await drv.page.getByTestId('chat-send').or(drv.page.getByRole('button', { name: /^(Send|Gửi)$/i })).first().click();
  await drv.shot('chat-driver-reply');

  // Deliver.
  await drv.page.getByTestId('driver-deliver-button').click();
  await until(async () => ((await orderOf(adminTok, orderId))?.status === 'DELIVERED' ? true : null), 20_000, 500, 'DELIVERED');
  await drv.shot('delivered');

  // Customer reviews the restaurant.
  await cust.page.reload();
  await expect(cust.page.getByText(/DELIVERED|Delivered/i).first()).toBeVisible();
  await cust.shot('delivered-order-page');
  const writeBtn = cust.page.getByRole('button', { name: /Write a Review/i }).or(cust.page.getByTestId('write-review-button')).first();
  if (await writeBtn.count()) await writeBtn.click();
  const form = cust.page.locator('form').filter({ has: cust.page.locator('#comment') }).first();
  await form.locator('button[type="button"]').nth(4).click();
  await cust.page.locator('#comment').fill('Do an ngon, giao nhanh');
  await cust.shot('review-form');
  await cust.page.getByRole('button', { name: /Submit Review/i }).click();
  await expect(cust.page.getByText('Do an ngon, giao nhanh').first()).toBeVisible();
  await cust.shot('review-posted');
  const rt = await api(adminTok, 'GET', `/orders/${orderId}`);
  expect(rt.json?.data?.status ?? rt.json?.status).toBe('DELIVERED');
});
