import { test, expect, loginUI, apiLogin, api, ADMIN, CUSTOMER, WEB_URL, until, sleep } from './lib';

// Flow 5: admin "Giờ cao điểm" raises the surge multiplier, the customer sees the surge badge in the ride quote; "Hết cao điểm" returns to x1.00.
test('flow 5: peak hour surge visible to the customer, then back to 1.0', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await api(adminTok, 'POST', '/admin/live/demo/bots', { city: 'danang', count: 120 });
  await until(async () => {
    const s = await api(adminTok, 'GET', '/admin/live/snapshot?city=danang');
    return ((s.json?.data?.drivers ?? []).filter((d: any) => d.status === 'AVAILABLE').length >= 60) || null;
  }, 120_000, 3000, '60 bots available');
  const adm = await flow.actor('main');
  const cust = await flow.actor('customer');
  await loginUI(adm.page, 'admin', ADMIN);
  await adm.page.goto(`${WEB_URL}/admin/live`);
  await expect(adm.page.getByTestId('surge')).toContainText('x1.00', { timeout: 20_000 });
  await adm.shot('surge-before-x1.00');

  await adm.page.getByRole('button', { name: 'Giờ cao điểm' }).click();
  await expect(adm.page.getByTestId('surge')).not.toContainText('x1.00', { timeout: 90_000 });
  await adm.shot('surge-peak-raised');
  flow.note(`admin surge text after peak: ${await adm.page.getByTestId('surge').textContent()}`);

  await loginUI(cust.page, 'customer', CUSTOMER);
  await cust.page.goto(`${WEB_URL}/ride`);
  const map = cust.page.getByTestId('live-map');
  await expect(map).toBeVisible({ timeout: 20_000 });
  const box = (await map.boundingBox())!;
  await map.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await map.click({ position: { x: box.width / 2 + 90, y: box.height / 2 - 60 } });
  await expect(cust.page.getByTestId('ride-quote')).toBeVisible({ timeout: 20_000 });
  await expect(cust.page.getByTestId('surge-badge')).toBeVisible({ timeout: 20_000 });
  await cust.shot('quote-with-surge-badge');

  await adm.page.getByRole('button', { name: 'Hết cao điểm' }).click();
  await expect(adm.page.getByTestId('surge')).toContainText('x1.00', { timeout: 120_000 });
  await adm.shot('surge-back-to-x1.00');
  await cust.page.reload();
  await map.waitFor();
  await sleep(500);
  await cust.shot('customer-after-peak-end');
  await api(adminTok, 'POST', '/admin/live/demo/bots', { city: 'danang', count: 0 });
});
