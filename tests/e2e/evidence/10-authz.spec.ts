import { test, expect, apiLogin, api, ADMIN, CUSTOMER, DRIVER1, DRIVER2, WEB_URL, GATEWAY_URL, DANANG, bookRideApi, onlyDriver, until, orderOf, driverAt } from './lib';

// Flow 10: authorization matrix. The page below runs every request from the browser (fetch) and renders the real responses.
test('flow 10: 401 / 403 matrix rendered from real gateway responses', async ({ flow }) => {
  const adminTok = await apiLogin(ADMIN);
  await onlyDriver(adminTok, [DRIVER1]);
  const custTok = await apiLogin(CUSTOMER);
  const cust2Tok = await apiLogin('customer2@foodiego.com');
  const d1 = await apiLogin(DRIVER1);
  const d2 = await apiLogin(DRIVER2);
  await driverAt(d1, DANANG.a);
  const orderId = await bookRideApi(custTok, DANANG.a, DANANG.b);
  await until(async () => ((await api(d1, 'GET', '/dispatch/offers/current')).json?.data?.orderId === orderId ? true : null), 40_000, 500, 'offer');
  await api(d1, 'POST', `/dispatch/offers/${orderId}/accept`);
  await until(async () => ((await orderOf(adminTok, orderId))?.status === 'ASSIGNED' ? true : null), 15_000, 500, 'ASSIGNED');

  const cases = [
    { name: 'No token: GET /orders', tok: null, method: 'GET', path: '/orders', want: 401 },
    { name: 'Garbage token: GET /orders', tok: 'a.b.c', method: 'GET', path: '/orders', want: 401 },
    { name: 'Customer: admin demo bots', tok: custTok, method: 'POST', path: '/admin/live/demo/bots', body: { city: 'danang', count: 1 }, want: 403 },
    { name: 'Driver: admin live snapshot', tok: d1, method: 'GET', path: '/admin/live/snapshot?city=danang', want: 403 },
    { name: 'Customer: go online as a driver', tok: custTok, method: 'POST', path: '/location/online', want: 403 },
    { name: 'Other customer: read someone else\'s delivery (PII)', tok: cust2Tok, method: 'GET', path: `/delivery/order/${orderId}`, want: 403 },
    { name: 'Other driver: read the delivery of another driver', tok: d2, method: 'GET', path: `/delivery/order/${orderId}`, want: 403 },
    { name: 'Other driver: mark someone else\'s order PICKED_UP', tok: d2, method: 'POST', path: `/orders/${orderId}/driver-status`, body: { status: 'PICKED_UP' }, want: 403 },
    { name: 'Customer: driver-status on a ride', tok: custTok, method: 'POST', path: `/orders/${orderId}/driver-status`, body: { status: 'PICKED_UP' }, want: 403 },
    { name: 'Other customer: cancel someone else\'s order', tok: cust2Tok, method: 'POST', path: `/orders/${orderId}/cancel`, body: {}, want: [403, 404] },
    { name: 'Customer: resolve stuck order (admin only)', tok: custTok, method: 'POST', path: `/admin/orders/${orderId}/resolve`, body: { action: 'DELIVERED', reason: 'x' }, want: 403 },
    { name: 'Internal API from the public gateway', tok: adminTok, method: 'POST', path: `/internal/orders/${orderId}/fail`, body: {}, want: [401, 403, 404] },
    { name: 'OK control: assigned driver reads own delivery', tok: d1, method: 'GET', path: `/delivery/order/${orderId}`, want: [200, 404] },
    { name: 'OK control: admin reads the live snapshot', tok: adminTok, method: 'GET', path: '/admin/live/snapshot?city=danang', want: 200 },
  ];

  const a = await flow.actor('main');
  await a.page.goto(`${WEB_URL}/login`);
  const rows = await a.page.evaluate(async ({ cases, gw }) => {
    const out: any[] = [];
    for (const c of cases) {
      const res = await fetch(`${gw}/api/v1${c.path}`, {
        method: c.method,
        headers: { 'Content-Type': 'application/json', ...(c.tok ? { Authorization: `Bearer ${c.tok}` } : {}) },
        body: c.body ? JSON.stringify(c.body) : undefined,
      });
      const t = await res.text();
      out.push({ name: c.name, status: res.status, want: c.want, body: t.slice(0, 110) });
    }
    return out;
  }, { cases, gw: GATEWAY_URL });
  await a.page.evaluate((rows) => {
    const ok = (r: any) => [].concat(r.want).includes(r.status);
    document.body.innerHTML = `<style>body{font:14px system-ui;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px 8px;text-align:left}.ok{background:#e6f7e9}.bad{background:#fde8e8}code{font-size:12px}</style>
    <h2>GoFood authorization matrix (real responses from the gateway)</h2>
    <table><tr><th>Case</th><th>Expected</th><th>Got</th><th>Body</th></tr>${rows.map((r: any) => `<tr class="${ok(r) ? 'ok' : 'bad'}"><td>${r.name}</td><td>${[].concat(r.want).join(' / ')}</td><td><b>${r.status}</b></td><td><code>${r.body.replace(/</g, '&lt;')}</code></td></tr>`).join('')}</table>`;
  }, rows);
  await a.shot('authz-matrix');
  flow.note(rows.map((r: any) => `${r.status} ${r.name}`).join('\n- '));
  for (const r of rows) expect([].concat(r.want as any), r.name).toContain(r.status);
  await api(d1, 'POST', `/orders/${orderId}/driver-status`, { status: 'PICKED_UP' });
  await api(d1, 'POST', `/orders/${orderId}/driver-status`, { status: 'DELIVERED' });
});
