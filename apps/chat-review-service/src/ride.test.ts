import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, type OrderInfo } from './app.js';
import type { Store, Message, Review } from './store.js';

const O = '11111111-1111-1111-1111-111111111111';
const D = '33333333-3333-3333-3333-333333333333';
const ride: OrderInfo = { orderId: O, status: 'DELIVERED', customerId: 'c1', driverId: D, restaurantId: null, merchantUserIds: [], serviceType: 'RIDE' };

function memStore(): Store {
  const msgs: Message[] = []; const revs: Review[] = [];
  const rate = (l: Review[]) => ({ averageRating: l.reduce((a, r) => a + r.rating, 0) / (l.length || 1), totalReviews: l.length });
  return {
    async listMessages(id) { return msgs.filter((m) => m.orderId === id); },
    async addMessage(m) { const x = { ...m, id: String(msgs.length), createdAt: 'now' }; msgs.push(x); return x; },
    async addReview(r) {
      if (revs.some((x) => x.orderId === r.orderId && x.targetType === r.targetType)) return null;
      const x = { ...r, id: String(revs.length), isActive: true, createdAt: 'now', updatedAt: 'now' }; revs.push(x); return x;
    },
    async listReviews() { return []; },
    async rating() { return { averageRating: 0, totalReviews: 0 }; },
    async listDriverReviews(id) { return revs.filter((r) => r.driverId === id); },
    async driverRating(id) { return rate(revs.filter((r) => r.driverId === id)); },
    async reviewByOrder(id) { return revs.find((r) => r.orderId === id) ?? null; },
  };
}

async function start(order: OrderInfo = ride) {
  const server = createApp({ store: memStore(), lookupOrder: async () => order, internalToken: 'tok', nodeEnv: 'test' });
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, uid: string, role: string, body?: unknown) => {
    const r = await fetch(base + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-internal-token': 'tok', 'x-user-id': uid, 'x-user-role': role },
    });
    return { status: r.status, json: (await r.json()) as any };
  };
  return { call, close: () => { server.closeAllConnections(); server.close(); } };
}
const chat = `/api/v1/chat/${O}/messages`;

test('RIDE chat: customer and driver only, merchant 403', async () => {
  const s = await start();
  assert.equal((await s.call('POST', chat, 'c1', 'customer', { text: 'hi' })).status, 201);
  assert.equal((await s.call('POST', chat, D, 'driver', { text: 'on my way' })).status, 201);
  assert.equal((await s.call('GET', chat, 'm1', 'merchant')).status, 403);
  assert.equal((await s.call('POST', chat, 'm1', 'merchant', { text: 'x' })).status, 403);
  assert.equal((await s.call('GET', chat, 'other', 'driver')).status, 403);
  assert.equal((await s.call('GET', chat, 'c1', 'customer')).json.data.length, 2);
  s.close();
});

test('driver rating: owner customer, DELIVERED only, once', async () => {
  const s = await start();
  const post = (uid: string, role: string, b: any) => s.call('POST', '/api/v1/reviews', uid, role, b);
  assert.equal((await post('c2', 'customer', { orderId: O, rating: 5, target: 'DRIVER' })).status, 403);
  assert.equal((await post(D, 'driver', { orderId: O, rating: 5, target: 'DRIVER' })).status, 403);
  assert.equal((await post('c1', 'customer', { orderId: O, rating: 5, target: 'RESTAURANT' })).status, 400);
  const ok = await post('c1', 'customer', { orderId: O, rating: 4, comment: 'nice', target: 'DRIVER' });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.data.driverId, D);
  assert.equal(ok.json.data.targetType, 'DRIVER');
  assert.equal((await post('c1', 'customer', { orderId: O, rating: 5, target: 'DRIVER' })).status, 409);
  const list = await s.call('GET', `/api/v1/reviews/driver/${D}`, 'x', 'customer');
  assert.equal(list.status, 200);
  assert.equal(list.json.data.length, 1);
  assert.deepEqual(list.json.rating, { averageRating: 4, totalReviews: 1 });
  assert.equal((await s.call('GET', '/api/v1/reviews/driver/nope', 'x', 'customer')).status, 400);
  s.close();
});

test('driver rating refused before DELIVERED', async () => {
  const s = await start({ ...ride, status: 'PICKED_UP' });
  assert.equal((await s.call('POST', '/api/v1/reviews', 'c1', 'customer', { orderId: O, rating: 5, target: 'DRIVER' })).status, 409);
  s.close();
});
