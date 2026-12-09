import { test, expect, loginUI, apiLogin, api, ADMIN, WEB_URL, until, sleep } from './lib';

// Flow 4: admin opens the live map, adds 300 Da Nang bots and watches them move along the road graph.
test('flow 4: live map with 300 bots driving on OSM roads', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await api(adminTok, 'POST', '/admin/live/demo/bots', { city: 'danang', count: 0 });
  const a = await flow.actor('main');
  await loginUI(a.page, 'admin', ADMIN);
  await a.page.goto(`${WEB_URL}/admin/live`);
  await expect(a.page.getByTestId('live-map')).toBeVisible({ timeout: 20_000 });
  await expect(a.page.getByTestId('surge')).toBeVisible();
  await a.shot('live-map-empty');

  await a.page.getByLabel('Số bot').fill('300');
  await a.page.getByRole('button', { name: 'Đặt số bot' }).click();
  await a.shot('bots-300-requested');
  const online = async () => {
    const s = await api(adminTok, 'GET', '/admin/live/snapshot?city=danang');
    return (s.json?.data?.drivers ?? s.json?.drivers ?? []).filter((d: any) => d.status !== 'OFFLINE').length;
  };
  await until(async () => ((await online()) >= 60 ? true : null), 120_000, 3000, '60 bots online');
  await a.page.reload();
  await expect(a.page.getByText(/Tài xế: \d+/)).toBeVisible();
  await a.shot('bots-ramping-up');
  await until(async () => ((await online()) >= 250 ? true : null), 150_000, 3000, '250 bots online');
  await sleep(2000);
  await a.page.reload();
  await expect(a.page.getByTestId('live-map')).toBeVisible();
  await sleep(1500);
  await a.shot('bots-on-the-map-t0');
  const label0 = await a.page.getByText(/Tài xế: \d+/).textContent();
  flow.note(`driver counter at t0: ${label0}; online bots via API: ${await online()}`);
  await sleep(20_000);
  await a.shot('bots-on-the-map-t20s-markers-moved');
  await a.page.getByTestId('live-map').scrollIntoViewIfNeeded();
  await a.shot('bots-on-the-map-t20s-final');
});
