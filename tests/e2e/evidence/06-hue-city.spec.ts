import { test, expect, loginUI, apiLogin, api, driverAt, drive, ADMIN, CUSTOMER, DRIVER1, WEB_URL, HUE, until, orderOf, bookRideApi, onlyDriver } from './lib';

// Flow 6: admin switches Hue on, switches the map to Hue, a ride is booked and delivered in Hue.
test('flow 6: Hue enabled, city switch, ride booked and delivered in Hue', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await onlyDriver(adminTok, [DRIVER1]);
  const adm = await flow.actor('main');
  const cust = await flow.actor('customer');
  await loginUI(adm.page, 'admin', ADMIN);
  await adm.page.goto(`${WEB_URL}/admin/live`);
  await expect(adm.page.getByTestId('live-map')).toBeVisible({ timeout: 20_000 });
  await adm.shot('live-map-danang');
  await adm.page.getByRole('button', { name: 'Bật Huế' }).click();
  await adm.page.reload();
  await adm.page.getByLabel('Thành phố').selectOption('hue');
  await expect(adm.page.getByLabel('Thành phố')).toHaveValue('hue');
  await adm.shot('city-switched-to-hue');

  const custTok = await apiLogin(CUSTOMER);
  const drvTok = await apiLogin(DRIVER1);
  await driverAt(drvTok, HUE.a);
  await adm.page.reload();
  await adm.page.getByLabel('Thành phố').selectOption('hue');
  await adm.shot('hue-driver-online');
  const orderId = await bookRideApi(custTok, HUE.a, HUE.b);
  await loginUI(cust.page, 'customer', CUSTOMER);
  await cust.page.goto(`${WEB_URL}/orders/${orderId}`);
  await cust.shot('hue-ride-searching');
  await until(async () => ((await (await api(drvTok, 'GET', '/dispatch/offers/current')).json?.data?.orderId) === orderId ? true : null), 30_000, 500, 'offer in Hue');
  await api(drvTok, 'POST', `/dispatch/offers/${orderId}/accept`);
  await until(async () => ((await orderOf(adminTok, orderId))?.status === 'ASSIGNED' ? true : null), 15_000, 500, 'ASSIGNED');
  await cust.page.reload();
  await cust.shot('hue-ride-assigned');
  await api(drvTok, 'POST', `/orders/${orderId}/driver-status`, { status: 'PICKED_UP' });
  await drive(drvTok, HUE.a, HUE.b, 8, 700);
  await api(drvTok, 'POST', `/orders/${orderId}/driver-status`, { status: 'DELIVERED' });
  await until(async () => ((await orderOf(adminTok, orderId))?.status === 'DELIVERED' ? true : null), 20_000, 500, 'DELIVERED');
  await cust.page.reload();
  await expect(cust.page.getByText(/DELIVERED|Delivered/i).first()).toBeVisible();
  await cust.shot('hue-ride-delivered');
  const o = await orderOf(adminTok, orderId);
  flow.note(`order ${orderId} cityId=${o.cityId}`);
  expect(o.cityId).toBe('hue');
  await adm.page.reload();
  await adm.page.getByLabel('Thành phố').selectOption('hue');
  await adm.shot('hue-admin-after');
});
