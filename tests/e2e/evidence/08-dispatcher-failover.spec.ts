import { test, expect, loginUI, apiLogin, api, driverAt, ADMIN, CUSTOMER, DRIVER1, WEB_URL, DANANG, until, orderOf, bookRideApi, onlyDriver, sh, GRAFANA_URL, sleep } from './lib';

// Flow 8: admin kills dispatch-1; dispatch-2 keeps matching; Grafana "Dispatch reclaims" panel.
test('flow 8: kill dispatch-1, dispatch-2 takes over and the order is still assigned', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await onlyDriver(adminTok, [DRIVER1]);
  sh('docker update --restart=no foodiego-dispatch-1 >/dev/null; docker start foodiego-dispatch-1 >/dev/null 2>&1 || true');
  const adm = await flow.actor('main');
  const graf = await flow.actor('grafana');
  try {
    await loginUI(adm.page, 'admin', ADMIN);
    await adm.page.goto(`${WEB_URL}/admin/live`);
    await expect(adm.page.getByText('dispatch-1: sống')).toBeVisible({ timeout: 30_000 });
    await expect(adm.page.getByText('dispatch-2: sống')).toBeVisible();
    await adm.shot('both-dispatchers-alive');

    // 3 jobs are already in flight when we pull the plug.
    const custTok = await apiLogin(CUSTOMER);
    const drvTok = await apiLogin(DRIVER1);
    await driverAt(drvTok, DANANG.a);
    await adm.page.getByRole('button', { name: 'Tắt dispatch-1' }).click();
    await adm.shot('kill-dispatch-1-clicked');
    await expect(adm.page.getByText('dispatch-1: chết')).toBeVisible({ timeout: 40_000 });
    await expect(adm.page.getByText('dispatch-2: sống')).toBeVisible();
    await adm.shot('dispatch-1-dead-dispatch-2-alive');

    const orderId = await bookRideApi(custTok, DANANG.a, DANANG.b);
    await until(async () => ((await api(drvTok, 'GET', '/dispatch/offers/current')).json?.data?.orderId === orderId ? true : null), 40_000, 500, 'offer from dispatch-2');
    await api(drvTok, 'POST', `/dispatch/offers/${orderId}/accept`);
    await until(async () => ((await orderOf(adminTok, orderId))?.status === 'ASSIGNED' ? true : null), 15_000, 500, 'ASSIGNED');
    await adm.shot('order-assigned-by-dispatch-2');
    flow.note(`order ${orderId} ASSIGNED while dispatch-1 was down`);

    // Grafana: dispatch reclaims panel.
    const auth = 'Basic ' + Buffer.from('admin:admin123').toString('base64');
    await graf.page.setExtraHTTPHeaders({ Authorization: auth });
    await graf.page.goto(`${GRAFANA_URL}/d/gofood-live/gofood-live?orgId=1&viewPanel=7&from=now-15m&to=now&refresh=5s`);
    await sleep(8000);
    await graf.shot('grafana-dispatch-reclaims-panel');
    await graf.page.goto(`${GRAFANA_URL}/d/gofood-live/gofood-live?orgId=1&viewPanel=10&from=now-15m&to=now&refresh=5s`);
    await sleep(6000);
    await graf.shot('grafana-dispatcher-health-panel');
    await api(drvTok, 'POST', `/orders/${orderId}/driver-status`, { status: 'PICKED_UP' });
    await api(drvTok, 'POST', `/orders/${orderId}/driver-status`, { status: 'DELIVERED' });
  } finally {
    sh('docker start foodiego-dispatch-1 >/dev/null 2>&1; docker update --restart=unless-stopped foodiego-dispatch-1 >/dev/null || true');
  }
  await adm.page.reload();
  await expect(adm.page.getByText('dispatch-1: sống')).toBeVisible({ timeout: 60_000 });
  await adm.shot('dispatch-1-restarted');
});
