import { test, expect, loginUI, apiLogin, api, onlyDriver, driverAt, ADMIN, CUSTOMER, DRIVER1, DRIVER2, WEB_URL, DANANG, bookRideApi, currentOffer, until, orderOf } from './lib';

// Flow 3: driver1 declines one offer and lets another expire; dispatch offers each to the next driver (driver2).
test('flow 3: decline and expiry both move the offer to the next driver', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await onlyDriver(adminTok, [DRIVER1, DRIVER2]);
  const d1 = await flow.actor('main');
  const custTok = await apiLogin(CUSTOMER);
  const t1 = await apiLogin(DRIVER1);
  const t2 = await apiLogin(DRIVER2);

  await driverAt(t1, DANANG.a);
  await driverAt(t2, { lat: DANANG.a.lat + 0.004, lng: DANANG.a.lng }); // farther: offered second
  await loginUI(d1.page, 'driver', DRIVER1);
  await d1.page.goto(`${WEB_URL}/driver`);
  await expect(d1.page.getByText('Đang trực tuyến')).toBeVisible({ timeout: 20_000 });
  await d1.shot('driver1-online');

  // Round 1: decline.
  const order1 = await bookRideApi(custTok, DANANG.a, DANANG.b);
  await expect(d1.page.getByRole('button', { name: /Từ chối/ })).toBeVisible({ timeout: 40_000 });
  await d1.shot('offer-1-modal');
  await d1.page.getByRole('button', { name: /Từ chối/ }).click();
  await d1.shot('offer-1-declined');
  const o2 = await until(async () => ((await currentOffer(t2))?.orderId === order1 ? true : null), 20_000, 500, 'offer to driver2');
  expect(o2).toBe(true);
  await d1.shot('offer-1-moved-to-driver2');
  await api(t2, 'POST', `/dispatch/offers/${order1}/accept`);
  await until(async () => ((await orderOf(adminTok, order1))?.status === 'ASSIGNED' ? true : null), 15_000, 500, 'ASSIGNED d2');
  await api(custTok, 'POST', `/orders/${order1}/cancel`, {});

  // Round 2: let it expire (15 s).
  await driverAt(t1, DANANG.a);
  await driverAt(t2, { lat: DANANG.a.lat + 0.004, lng: DANANG.a.lng });
  const order2 = await bookRideApi(custTok, DANANG.a, DANANG.b);
  await expect(d1.page.getByTestId('offer-countdown')).toBeVisible({ timeout: 40_000 });
  await d1.shot('offer-2-countdown-start');
  await expect(d1.page.getByTestId('offer-countdown')).toBeHidden({ timeout: 30_000 });
  await d1.shot('offer-2-expired-modal-gone');
  await until(async () => ((await currentOffer(t2))?.orderId === order2 ? true : null), 20_000, 500, 'offer to driver2 after expiry');
  await api(t2, 'POST', `/dispatch/offers/${order2}/accept`);
  await until(async () => {
    const o = await orderOf(adminTok, order2);
    return o?.status === 'ASSIGNED' ? true : null;
  }, 15_000, 500, 'ASSIGNED d2 after expiry');
  await d1.shot('offer-2-assigned-to-next-driver');
  await api(custTok, 'POST', `/orders/${order2}/cancel`, {});
});
