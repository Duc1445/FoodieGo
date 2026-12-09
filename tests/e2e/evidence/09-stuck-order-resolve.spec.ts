import { snap, test, expect, loginUI, apiLogin, api, driverAt, ADMIN, CUSTOMER, DRIVER1, WEB_URL, DANANG, until, orderOf, bookRideApi, onlyDriver, sh } from './lib';

// Flow 9: orders stuck in PICKED_UP > 1 h. Time is accelerated by rewriting phaseAtMs of the driver hash in Redis
// (the real dispatch sweeper then flags the order); admin resolves one as delivered and cancels the other with a reason.
test('flow 9: stuck PICKED_UP orders handled with the two admin buttons', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await onlyDriver(adminTok, [DRIVER1]);
  const custTok = await apiLogin(CUSTOMER);
  const drvTok = await apiLogin(DRIVER1);
  const me = await api(drvTok, 'GET', '/location/me');
  const driverId = (await api(drvTok, 'GET', '/auth/me')).json?.data?.id ?? '00000000-0000-4000-3333-000000000001';

  const ids: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    await driverAt(drvTok, DANANG.a);
    const orderId = await bookRideApi(custTok, DANANG.a, DANANG.b);
    await until(async () => ((await api(drvTok, 'GET', '/dispatch/offers/current')).json?.data?.orderId === orderId ? true : null), 40_000, 500, 'offer');
    await api(drvTok, 'POST', `/dispatch/offers/${orderId}/accept`);
    await until(async () => ((await orderOf(adminTok, orderId))?.status === 'ASSIGNED' ? true : null), 15_000, 500, 'ASSIGNED');
    await api(drvTok, 'POST', `/orders/${orderId}/driver-status`, { status: 'PICKED_UP' });
    await until(async () => ((await orderOf(adminTok, orderId))?.status === 'PICKED_UP' ? true : null), 15_000, 500, 'PICKED_UP');
    ids.push(orderId);
    // dispatch learns about PICKED_UP from the order event; rewrite phaseAtMs only after it has written the phase
    await until(async () => ((await api(drvTok, 'GET', '/location/me')).json?.phase === 'PICKED_UP' ? true : null), 20_000, 500, 'dispatch saw PICKED_UP');
    if (i === 0) {
      // time-accelerate the first order: pretend it was picked up 61 minutes ago, keep the driver "alive".
      sh(`docker exec foodiego-redis redis-cli -a redis123 --no-auth-warning HSET gf:drv:${driverId} phaseAtMs ${Date.now() - 61 * 60_000}`);
      await until(async () => ((await snap(adminTok)).stuck ?? []).includes(orderId) || null, 90_000, 2000, 'order flagged stuck by the dispatch sweeper');
      // free the driver for the second order: mark delivered path is the admin's job, so use another driver hash trick below.
      sh(`docker exec foodiego-redis redis-cli -a redis123 --no-auth-warning HSET gf:drv:${driverId} status AVAILABLE orderId '' phase ''`);
    }
  }
  flow.note('time acceleration: HSET gf:drv:<driver> phaseAtMs <now-61min>, then the real sweepStuck pass flags the order (every 30 s)');
  sh(`docker exec foodiego-redis redis-cli -a redis123 --no-auth-warning HSET gf:drv:${driverId} phaseAtMs ${Date.now() - 62 * 60_000} status BUSY orderId ${ids[1]} phase PICKED_UP`);
  await until(async () => ((await snap(adminTok)).stuck ?? []).includes(ids[1]) || null, 90_000, 2000, 'second order flagged');

  const adm = await flow.actor('main');
  await loginUI(adm.page, 'admin', ADMIN);
  await adm.page.goto(`${WEB_URL}/admin/live`);
  await expect(adm.page.getByText('Đơn bị kẹt')).toBeVisible({ timeout: 30_000 });
  await adm.shot('stuck-panel-two-orders');
  const row1 = adm.page.locator('div').filter({ hasText: `#${ids[0].slice(0, 8)}` }).filter({ has: adm.page.getByRole('button', { name: 'Đánh dấu đã giao' }) }).last();
  await row1.getByRole('button', { name: 'Đánh dấu đã giao' }).click();
  await until(async () => ((await orderOf(adminTok, ids[0]))?.status === 'DELIVERED' ? true : null), 20_000, 500, 'resolved as DELIVERED');
  await adm.shot('first-order-marked-delivered');
  adm.page.once('dialog', (d) => d.accept('Tai xe mat lien lac, khach khong nhan hang'));
  const row2 = adm.page.locator('div').filter({ hasText: `#${ids[1].slice(0, 8)}` }).filter({ has: adm.page.getByRole('button', { name: 'Hủy kèm lý do' }) }).last();
  await row2.getByRole('button', { name: 'Hủy kèm lý do' }).click();
  await until(async () => ((await orderOf(adminTok, ids[1]))?.status === 'CANCELLED' ? true : null), 20_000, 500, 'resolved as CANCELLED');
  await adm.shot('second-order-cancelled-with-reason');
  const detail = await adm.page.goto(`${WEB_URL}/admin/orders/${ids[1]}`);
  expect(detail?.ok()).toBeTruthy();
  await adm.shot('admin-order-detail-cancelled');
  void me;
});
