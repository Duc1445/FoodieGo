// E5: chat-review-service is stopped half way through 1,000 cash food orders. Target: >= 99.9% of orders succeed.
// Success = checkout 201 and the order is not FAILED 60 s later.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { percentiles, summarizeStatuses } from '../lib/stats.mjs';
import { restartGateway } from '../lib/collect.mjs';
import { adminToken, listAdminOrders } from '../../e2e/helpers/live.mjs';
import { login } from '../../e2e/helpers/auth.mjs';
import { addToCartAndCheckout } from '../../e2e/helpers/fixtures.mjs';
import { startService, stopService, waitForServiceHealth } from '../../e2e/helpers/docker.mjs';
import { gw, sleep, unwrap } from '../../e2e/helpers/http.mjs';
import { CONFIG, REPO_ROOT } from '../../e2e/helpers/config.mjs';

const TARGET = { successRate: 0.999 };
const ORDERS = 1000;
const STOP_AT = 500;
const WORKERS = 20; // one sim customer each: a cart belongs to one user, so workers must not share customers
const CHAT = 'chat-review-service';
const SIM = JSON.parse(readFileSync(join(REPO_ROOT, 'scripts', 'demo', 'data', 'v1', 'sim-accounts.json'), 'utf8'));

export function plan() {
  return { id: 'E5', target: TARGET, orders: ORDERS, chatStoppedAtOrder: STOP_AT, workers: WORKERS, settleS: 60 };
}

/** Every menu item of every restaurant (seeded stock is 1,000 per item, so spreading keeps stock far from empty). */
async function menuItems() {
  const rs = unwrap((await gw('GET', '/api/v1/restaurants')).data) || [];
  const out = [];
  for (const r of rs) {
    const cats = unwrap((await gw('GET', `/api/v1/restaurants/${r.id}/menu`)).data) || [];
    for (const c of cats) for (const it of c.items ?? [c]) if (it.id && it.is_available !== false) out.push(it.id);
  }
  if (!out.length) throw new Error('no menu items found');
  return out;
}

export async function run(ctx) {
  const log = ctx.log ?? console.log;
  execFileSync('pnpm', ['demo:reset'], { cwd: REPO_ROOT, stdio: 'inherit', shell: true });
  await restartGateway();
  const admin = ctx.adminTok ?? await adminToken();
  const customers = SIM.customers.filter((c) => c.cityId === 'danang').slice(0, WORKERS);
  const sessions = await Promise.all(customers.map((c) => login(c.email, CONFIG.DEMO_PASSWORD, { fresh: true })));
  const items = await menuItems();

  const placed = [];          // { orderId, status }
  let next = 0;
  let chatStopped = false;
  let outageOver = false;
  const probe = { orderId: null, token: null, ms: [], statuses: [] };

  async function worker(w) {
    for (;;) {
      const i = next++;
      if (i >= ORDERS) return;
      if (i === STOP_AT) { stopService(CHAT); chatStopped = true; log(`E5 stopped ${CHAT} at order ${i}`); }
      const r = await addToCartAndCheckout(sessions[w].token, {
        menuItemId: items[i % items.length], addressId: customers[w].addressId, paymentMethod: 'CASH',
      }).catch((e) => ({ status: 0, orderId: null, err: String(e) }));
      placed.push({ orderId: r.orderId, status: r.status });
      if (r.status === 201 && !probe.orderId) Object.assign(probe, { orderId: r.orderId, token: sessions[w].token });
    }
  }

  const prober = (async () => {
    while (!outageOver) {
      await sleep(1000);
      if (!chatStopped || !probe.orderId) continue;
      const t0 = Date.now();
      const res = await gw('GET', `/api/v1/chat/${probe.orderId}/messages`, { token: probe.token });
      probe.ms.push(Date.now() - t0);
      probe.statuses.push(res.status);
    }
  })();

  try {
    await Promise.all(Array.from({ length: WORKERS }, (_, w) => worker(w)));
  } finally {
    outageOver = true;
    await prober;
    try { startService(CHAT); await waitForServiceHealth(`${CONFIG.CHAT_URL}/health`, { timeoutMs: 60_000 }); }
    catch (e) { log(`E5 WARNING: could not confirm ${CHAT} is back: ${e.message}`); }
  }

  log('E5 checkouts done, waiting 60 s before reading final statuses');
  await sleep(60_000);
  const final = new Map((await listAdminOrders(admin, { maxPages: 30 })).map((o) => [o.id, String(o.status).toUpperCase()]));
  const succeeded = placed.filter((p) => p.status === 201 && p.orderId && final.get(p.orderId) !== 'FAILED').length;
  const successRate = succeeded / ORDERS;
  return {
    target: TARGET, orders: ORDERS, chatStoppedAtOrder: STOP_AT, succeeded, successRate,
    chatDuringOutageMs: percentiles(probe.ms),
    chatDuringOutageStatuses: Object.fromEntries(Object.entries(Object.groupBy(probe.statuses, String)).map(([k, v]) => [k, v.length])),
    checkoutStatuses: summarizeStatuses(placed.map((p) => p.status)),
    met: successRate >= TARGET.successRate,
  };
}
