import { test, expect, loginUI, apiLogin, api, driverAt, drive, ADMIN, CUSTOMER, DRIVER1, WEB_URL, DANANG, until, orderOf, bookRideApi, onlyDriver, sleep } from './lib';

// Flow 7: bots enter a 45 s dead zone (grey dots) then replay buffered pings; a human driver's trip survives a 45 s silence.
test('flow 7: dead zone 45 s then offline replay, trip stays alive', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await onlyDriver(adminTok, [DRIVER1]);
  await api(adminTok, 'POST', '/admin/live/demo/bots', { city: 'danang', count: 40 });
  await until(async () => {
    const s = await api(adminTok, 'GET', '/admin/live/snapshot?city=danang');
    return ((s.json?.data?.drivers ?? []).filter((d: any) => d.status !== 'OFFLINE').length >= 30) || null;
  }, 120_000, 3000, '30 bots online');
  const adm = await flow.actor('main');
  await loginUI(adm.page, 'admin', ADMIN);
  await adm.page.goto(`${WEB_URL}/admin/live`);
  await expect(adm.page.getByTestId('live-map')).toBeVisible({ timeout: 20_000 });
  await adm.shot('before-dead-zone');

  // Human trip: driver1 takes a ride and then goes silent for 45 s.
  const custTok = await apiLogin(CUSTOMER);
  const drvTok = await apiLogin(DRIVER1);
  await driverAt(drvTok, DANANG.a);
  const orderId = await bookRideApi(custTok, DANANG.a, DANANG.b);
  await until(async () => ((await api(drvTok, 'GET', '/dispatch/offers/current')).json?.data?.orderId === orderId ? true : null), 40_000, 500, 'offer');
  await api(drvTok, 'POST', `/dispatch/offers/${orderId}/accept`);
  await until(async () => ((await orderOf(adminTok, orderId))?.status === 'ASSIGNED' ? true : null), 15_000, 500, 'ASSIGNED');
  await api(drvTok, 'POST', `/orders/${orderId}/driver-status`, { status: 'PICKED_UP' });

  await adm.page.getByRole('button', { name: 'Vùng mất sóng' }).click();
  await adm.shot('dead-zone-triggered-20-bots-45s');
  // Human driver: buffer 45 s of pings client-side, nothing is sent.
  const buffered: any[] = [];
  const t0 = Date.now();
  for (let i = 1; i <= 15; i += 1) {
    const f = i / 30;
    buffered.push({ lat: DANANG.a.lat + (DANANG.b.lat - DANANG.a.lat) * f, lng: DANANG.a.lng + (DANANG.b.lng - DANANG.a.lng) * f, recordedAtMs: t0 + i * 3000 });
  }
  await sleep(36_000);
  await adm.page.reload();
  await expect(adm.page.getByTestId('live-map')).toBeVisible();
  await sleep(1500);
  await adm.shot('during-dead-zone-grey-markers');
  const during = await orderOf(adminTok, orderId);
  flow.note(`order status during silence: ${during.status}`);
  expect(during.status).toBe('PICKED_UP');
  await sleep(14_000);
  const rep = await api(drvTok, 'POST', '/location/ping', { pings: buffered.map((p, i) => ({ ...p, recordedAtMs: Date.now() - (buffered.length - i) * 3000 })) });
  flow.note(`offline replay batch status: ${rep.status}`);
  expect([200, 202]).toContain(rep.status);
  await sleep(6000);
  await adm.page.reload();
  await expect(adm.page.getByTestId('live-map')).toBeVisible();
  await sleep(1500);
  await adm.shot('after-replay-markers-back');
  await api(drvTok, 'POST', `/orders/${orderId}/driver-status`, { status: 'DELIVERED' });
  await until(async () => ((await orderOf(adminTok, orderId))?.status === 'DELIVERED' ? true : null), 20_000, 500, 'DELIVERED');
  const after = await orderOf(adminTok, orderId);
  expect(after.status).toBe('DELIVERED');
  await adm.shot('trip-still-alive-delivered');
  await api(adminTok, 'POST', '/admin/live/demo/bots', { city: 'danang', count: 0 });
});
