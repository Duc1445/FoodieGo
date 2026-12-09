import { test, expect, loginUI, apiLogin, api, onlyDriver, driverAt, drive, ADMIN, CUSTOMER, DRIVER1, WEB_URL, until, orderOf, sleep } from './lib';

// Flow 2: ride quote + booking, driver offer modal (countdown), pickup, drop-off, driver review; second ride cancelled by the customer.
test('flow 2: ride booking, offer modal, trip, driver review and a customer cancel', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await onlyDriver(adminTok, [DRIVER1]);
  const cust = await flow.actor('main');
  const drv = await flow.actor('driver');
  const driverTok = await apiLogin(DRIVER1);

  await loginUI(cust.page, 'customer', CUSTOMER);
  await cust.page.goto(`${WEB_URL}/ride`);
  const map = cust.page.getByTestId('live-map');
  await expect(map).toBeVisible({ timeout: 20_000 });
  const box = (await map.boundingBox())!;
  const quoteReq = cust.page.waitForRequest((r) => r.url().includes('/rides/quote') && r.method() === 'POST');
  await map.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await cust.shot('pickup-selected');
  await map.click({ position: { x: box.width / 2 + 90, y: box.height / 2 - 60 } });
  const pickup = (await quoteReq).postDataJSON().pickup as { lat: number; lng: number };
  await expect(cust.page.getByTestId('ride-quote')).toBeVisible({ timeout: 20_000 });
  await cust.shot('quote');

  await driverAt(driverTok, pickup);
  await loginUI(drv.page, 'driver', DRIVER1);
  await drv.page.goto(`${WEB_URL}/driver`);
  await expect(drv.page.getByText('Đang trực tuyến')).toBeVisible({ timeout: 20_000 });
  await drv.shot('driver-online');

  await cust.page.getByRole('button', { name: /^Đặt xe$/ }).click();
  await cust.page.waitForURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 20_000 });
  const orderId = cust.page.url().match(/\/orders\/([0-9a-f-]{36})/)![1];
  await expect(cust.page.getByTestId('order-status-badge').or(cust.page.getByText(/SEARCHING_DRIVER|Searching Driver/i)).first()).toBeVisible({ timeout: 20_000 });
  await cust.shot('booked-searching');
  const take = drv.page.getByRole('button', { name: /^Nhận$/ });
  await expect(take).toBeVisible({ timeout: 40_000 });
  await expect(drv.page.getByTestId('offer-countdown')).toBeVisible();
  await drv.shot('offer-modal-countdown');
  await take.click();
  await drv.page.waitForURL('**/driver/active');
  await cust.page.reload();
  await expect(cust.page.getByText(/ASSIGNED|Assigned/i).first()).toBeVisible();
  await cust.shot('driver-assigned');

  await drv.page.goto(`${WEB_URL}/driver/orders/${orderId}`);
  const o = await orderOf(adminTok, orderId);
  await drive(driverTok, pickup, o.pickup ?? pickup, 3, 700);
  await drv.page.getByTestId('driver-pickup-button').click();
  await expect(drv.page.getByTestId('driver-deliver-button')).toBeVisible();
  await drv.shot('rider-picked-up');
  await cust.page.reload();
  await expect(cust.page.getByText(/PICKED_UP|Picked Up/i).first()).toBeVisible();
  await cust.shot('on-trip');
  await drive(driverTok, o.pickup ?? pickup, o.dropoff ?? pickup, 6, 700);
  await drv.page.getByTestId('driver-deliver-button').click();
  await until(async () => ((await orderOf(adminTok, orderId))?.status === 'DELIVERED' ? true : null), 20_000, 500, 'DELIVERED');
  await drv.shot('dropped-off');

  await cust.page.reload();
  await expect(cust.page.getByText(/DELIVERED|Delivered/i).first()).toBeVisible();
  await cust.shot('trip-finished');
  const writeBtn = cust.page.getByRole('button', { name: /Write a Review/i }).or(cust.page.getByTestId('write-review-button')).first();
  if (await writeBtn.count()) await writeBtn.click();
  const form = cust.page.locator('form').filter({ has: cust.page.locator('#comment') }).first();
  await form.locator('button[type="button"]').nth(4).click();
  await cust.page.locator('#comment').fill('Tai xe lai an toan, than thien');
  await cust.shot('driver-review-form');
  await cust.page.getByRole('button', { name: /Submit Review/i }).click();
  await expect(cust.page.getByText('Tai xe lai an toan, than thien').first()).toBeVisible();
  await cust.shot('driver-review-posted');

  // Second ride: the customer cancels while dispatch is still searching.
  await cust.page.goto(`${WEB_URL}/ride`);
  const map2 = cust.page.getByTestId('live-map');
  await expect(map2).toBeVisible();
  const box2 = (await map2.boundingBox())!;
  await map2.click({ position: { x: box2.width / 2 - 60, y: box2.height / 2 } });
  await map2.click({ position: { x: box2.width / 2 + 60, y: box2.height / 2 - 40 } });
  await expect(cust.page.getByTestId('ride-quote')).toBeVisible({ timeout: 20_000 });
  await api(driverTok, 'POST', '/location/offline', {}); // nobody to take it: stays SEARCHING_DRIVER
  await cust.page.getByRole('button', { name: /^Đặt xe$/ }).click();
  await cust.page.waitForURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 20_000 });
  await expect(cust.page.getByTestId('order-status-badge').or(cust.page.getByText(/SEARCHING_DRIVER|Searching Driver/i)).first()).toBeVisible({ timeout: 20_000 });
  await cust.shot('second-ride-searching');
  await cust.page.getByTestId('cancel-order-button').click();
  const confirm = cust.page.getByTestId('confirm-cancel-order');
  if (await confirm.count()) await confirm.click();
  await expect(cust.page.getByText(/CANCELLED|Cancelled|Đã hủy/i).first()).toBeVisible({ timeout: 20_000 });
  await cust.shot('second-ride-cancelled');
  await sleep(500);
});
