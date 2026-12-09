import * as pw from '@playwright/test';

const { test, expect } = (pw as unknown as { default?: typeof pw }).default ?? pw;
import {
  GATEWAY_URL,
  SEEDED,
  WEB_URL,
  apiDriverOnlineAt,
  apiLogin,
  loginCustomerUI,
  loginDriverUI,
} from './support.ts';

// Needs a stack with DEMO_MODE=true (driver "Lái thử" panel) and no bots competing for the offer
// (run api/*.test.mjs first, or POST /admin/live/demo/bots {city:'danang',count:0}).
test.describe('T11-04: ride with a real browser driver (Lái thử)', () => {
  test('customer books a ride, driver accepts in the modal and walks it to DELIVERED', async ({ browser }) => {
    test.setTimeout(180_000);
    const customerCtx = await browser.newContext();
    const driverCtx = await browser.newContext();
    const customerPage = await customerCtx.newPage();
    const driverPage = await driverCtx.newPage();
    try {
      // Keep the offer on driver1: bots and the other human drivers off.
      const adminToken = await apiLogin(SEEDED.ADMIN_EMAIL);
      await fetch(`${GATEWAY_URL}/api/v1/admin/live/demo/bots`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ city: 'danang', count: 0 }),
      });
      for (const email of ['driver2@foodiego.com', 'driver3@foodiego.com']) {
        await fetch(`${GATEWAY_URL}/api/v1/location/offline`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${await apiLogin(email)}`, 'Content-Type': 'application/json' },
          body: '{}',
        });
      }

      await loginCustomerUI(customerPage);
      await loginDriverUI(driverPage);

      // Customer picks pickup and drop-off on the map; the quote request tells us where the pickup is.
      await customerPage.goto(`${WEB_URL}/ride`);
      const map = customerPage.getByTestId('live-map');
      await expect(map).toBeVisible({ timeout: 15_000 });
      const box = (await map.boundingBox())!;
      const quoteReq = customerPage.waitForRequest((r) => r.url().includes('/rides/quote') && r.method() === 'POST');
      await map.click({ position: { x: box.width / 2, y: box.height / 2 } });
      await map.click({ position: { x: box.width / 2 + 90, y: box.height / 2 - 60 } });
      const pickup = (await quoteReq).postDataJSON().pickup as { lat: number; lng: number };
      await expect(customerPage.getByTestId('ride-quote')).toBeVisible({ timeout: 15_000 });

      // Driver stands at the pickup (location API), shows online in the UI and starts "Lái thử".
      const driverToken = await apiLogin(SEEDED.DRIVER_1_EMAIL);
      await apiDriverOnlineAt(driverToken, pickup.lat, pickup.lng);
      await driverPage.goto(`${WEB_URL}/driver`);
      await expect(driverPage.getByText('Đang trực tuyến')).toBeVisible({ timeout: 15_000 });
      const demoPanel = driverPage.getByText('Lái thử (chế độ demo)');
      await expect(demoPanel).toBeVisible({ timeout: 15_000 });
      const driveMap = driverPage.getByTestId('live-map').first();
      const dbox = (await driveMap.boundingBox())!;
      await driveMap.click({ position: { x: dbox.width / 2 + 40, y: dbox.height / 2 + 30 } });
      const startBtn = driverPage.getByRole('button', { name: /Bắt đầu lái thử/ });
      await expect(startBtn).toBeEnabled({ timeout: 15_000 });
      await startBtn.click();

      // Customer books; the driver accepts in the modal.
      await customerPage.getByRole('button', { name: /^Đặt xe$/ }).click();
      await customerPage.waitForURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 20_000 });
      const orderId = customerPage.url().match(/\/orders\/([0-9a-f-]{36})/)![1];

      const takeBtn = driverPage.getByRole('button', { name: /^Nhận$/ });
      await expect(takeBtn).toBeVisible({ timeout: 40_000 });
      await takeBtn.click();
      await driverPage.waitForURL('**/driver/active', { timeout: 15_000 });

      // Two buttons: pick up, then deliver.
      await driverPage.getByTestId('driver-pickup-button').click();
      await expect(driverPage.getByTestId('driver-deliver-button')).toBeVisible({ timeout: 15_000 });
      await driverPage.getByTestId('driver-deliver-button').click();

      await customerPage.goto(`${WEB_URL}/orders/${orderId}`);
      await expect(customerPage.getByText(/DELIVERED|Delivered/i).first()).toBeVisible({ timeout: 20_000 });
    } finally {
      await Promise.all([customerCtx.close(), driverCtx.close()]);
    }
  });
});
