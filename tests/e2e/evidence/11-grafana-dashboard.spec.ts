import { test, expect, GRAFANA_URL, sleep } from './lib';

// Flow 11: Grafana "GoFood Live" dashboard after the other flows have generated traffic.
test('flow 11: Grafana GoFood Live dashboard full screen', async ({ flow }) => {
  const g = await flow.actor('main', { viewport: { width: 1600, height: 1400 } });
  const auth = 'Basic ' + Buffer.from('admin:admin123').toString('base64');
  await g.page.setExtraHTTPHeaders({ Authorization: auth });
  await g.page.goto(`${GRAFANA_URL}/d/gofood-live/gofood-live?orgId=1&from=now-1h&to=now&refresh=5s&kiosk`);
  await sleep(15_000);
  await expect(g.page.locator('body')).not.toContainText('Dashboard not found');
  await g.shot('gofood-live-kiosk');
  await g.page.goto(`${GRAFANA_URL}/d/gofood-live/gofood-live?orgId=1&from=now-1h&to=now&refresh=5s`);
  await sleep(10_000);
  await g.shot('gofood-live-with-header');
});
