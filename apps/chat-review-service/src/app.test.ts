import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, type OrderInfo } from './app.js';
import type { Store, Message, Review } from './store.js';

const O = '11111111-1111-1111-1111-111111111111';
const R = '22222222-2222-2222-2222-222222222222';
const order: OrderInfo = { orderId: O, status: 'DELIVERED', customerId: 'c1', driverId: 'd1', restaurantId: R, merchantUserIds: ['m1'] };

function memStore(): Store {
  const msgs: Message[] = []; const revs: Review[] = [];
  return {
    async listMessages(id) { return msgs.filter((m) => m.orderId === id); },
    async addMessage(m) { const x = { ...m, id: String(msgs.length), createdAt: 'now' }; msgs.push(x); return x; },
    async addReview(r) {
      if (revs.some((x) => x.orderId === r.orderId && x.targetType === r.targetType)) return null;
      const x = { ...r, id: String(revs.length), isActive: true, createdAt: 'now', updatedAt: 'now' }; revs.push(x); return x;
    },
    async listReviews(id) { return revs.filter((r) => r.restaurantId === id); },
    async rating(id) { const l = revs.filter((r) => r.restaurantId === id); return { averageRating: l.reduce((a, r) => a + r.rating, 0) / (l.length || 1), totalReviews: l.length }; },
    async listDriverReviews(id) { return revs.filter((r) => r.driverId === id); },
    async driverRating(id) { const l = revs.filter((r) => r.driverId === id); return { averageRating: l.reduce((a, r) => a + r.rating, 0) / (l.length || 1), totalReviews: l.length }; },
    async reviewByOrder(id) { return revs.find((r) => r.orderId === id) ?? null; },
  };
}

async function start(lookup: (id: string) => Promise<OrderInfo | null> = async () => order, nodeEnv = 'test') {
  const server = createApp({ store: memStore(), lookupOrder: lookup, internalToken: 'tok', nodeEnv });
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, who: { uid?: string; role?: string; token?: string } = {}, body?: unknown) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (who.token !== '') headers['x-internal-token'] = who.token ?? 'tok';
    if (who.uid) headers['x-user-id'] = who.uid;
    if (who.role) headers['x-user-role'] = who.role;
    const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: (await r.json()) as any };
  };
  return { call, close: () => { server.closeAllConnections(); server.close(); } };
}
const as = (uid: string, role: string) => ({ uid, role });
const chat = `/api/v1/chat/${O}/messages`;

test('health open; token and identity required', async () => {
  const s = await start();
  assert.equal((await s.call('GET', '/health')).status, 200);
  assert.equal((await s.call('GET', chat, { ...as('c1', 'customer'), token: '' })).status, 401);
  assert.equal((await s.call('GET', chat, { ...as('c1', 'customer'), token: 'bad' })).status, 401);
  assert.equal((await s.call('GET', chat, { uid: 'c1' })).status, 401);
  assert.equal((await s.call('GET', chat, as('c1', 'CUSTOMER'))).status, 401);
  s.close();
});

test('refuses default token in production', () => {
  assert.throws(() => createApp({ store: memStore(), lookupOrder: async () => null, internalToken: 'dev-only-internal-token', nodeEnv: 'production' }));
});

test('chat participants and validation', async () => {
  const s = await start();
  for (const [u, r] of [['c1', 'customer'], ['d1', 'driver'], ['m1', 'merchant'], ['x', 'admin']]) {
    assert.equal((await s.call('POST', chat, as(u, r), { text: 'hi' })).status, 201, u);
  }
  assert.equal((await s.call('POST', chat, as('other', 'customer'), { text: 'hi' })).status, 403);
  assert.equal((await s.call('GET', chat, as('other', 'driver'))).status, 403);
  assert.equal((await s.call('POST', chat, as('c1', 'customer'), { text: '' })).status, 400);
  assert.equal((await s.call('POST', chat, as('c1', 'customer'), { text: 'a'.repeat(1001) })).status, 400);
  assert.equal((await s.call('POST', chat, as('c1', 'customer'), { text: 'a'.repeat(1000) })).status, 201);
  const l = await s.call('GET', `/chat/${O}/messages`, as('m1', 'merchant'));
  assert.equal(l.json.data.length, 5);
  s.close();
});

test('order lookup failure -> 503, missing -> 404', async () => {
  const bad = await start(async () => { throw new Error('down'); });
  assert.equal((await bad.call('GET', chat, as('c1', 'customer'))).status, 503);
  bad.close();
  const none = await start(async () => null);
  assert.equal((await none.call('GET', chat, as('c1', 'customer'))).status, 404);
  none.close();
});

test('review rules', async () => {
  const s = await start();
  const post = (w: any, b: any) => s.call('POST', '/api/v1/reviews', w, b);
  assert.equal((await post(as('d1', 'driver'), { orderId: O, rating: 5 })).status, 403);
  assert.equal((await post(as('c2', 'customer'), { orderId: O, rating: 5 })).status, 403);
  for (const rating of [0, 6, 2.5, '5', undefined]) {
    assert.equal((await post(as('c1', 'customer'), { orderId: O, rating })).status, 400, String(rating));
  }
  assert.equal((await post(as('c1', 'customer'), { rating: 5 })).status, 400);
  assert.equal((await s.call('GET', `/api/v1/reviews/order/${O}`, as('c1', 'customer'))).status, 404);
  // Wrong role is refused before the order lookup, so unknown ids answer 403 too.
  assert.equal((await post(as('m1', 'merchant'), { orderId: '00000000-0000-4000-8000-0000000000ff', rating: 5 })).status, 403);
  const ok = await post(as('c1', 'customer'), { orderId: O, rating: 5, comment: 'good' });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.data.restaurantId, R);
  assert.equal((await post(as('c1', 'customer'), { orderId: O, rating: 4 })).status, 409);
  const list = await s.call('GET', `/api/v1/reviews?restaurantId=${R}`, as('anyone', 'customer'));
  assert.equal(list.json.data.length, 1);
  assert.equal((await s.call('GET', '/api/v1/reviews', as('a', 'customer'))).status, 400);
  const byRest = await s.call('GET', `/api/v1/reviews/restaurant/${R}?limit=10`, as('anonymous', 'guest'));
  assert.equal(byRest.json.data.length, 1);
  const rating = await s.call('GET', `/api/v1/reviews/restaurant/${R}/rating`, as('anonymous', 'guest'));
  assert.deepEqual(rating.json.data, { averageRating: 5, totalReviews: 1 });
  assert.equal((await s.call('GET', '/reviews/restaurant/nope', as('a', 'customer'))).status, 400);
  const byOrder = await s.call('GET', `/api/v1/reviews/order/${O}`, as('c1', 'customer'));
  assert.equal(byOrder.json.data.comment, 'good');
  assert.equal((await s.call('GET', `/reviews/order/${O}`, as('anonymous', 'guest'))).status, 401);
  s.close();
});

test('review requires DELIVERED', async () => {
  const s = await start(async () => ({ ...order, status: 'PICKED_UP' }));
  assert.equal((await s.call('POST', '/reviews', as('c1', 'customer'), { orderId: O, rating: 5 })).status, 409);
  s.close();
});

test('guest allowed only for GET /reviews', async () => {
  const s = await start();
  const g = as('anonymous', 'guest');
  assert.equal((await s.call('GET', `/reviews?restaurantId=${R}`, g)).status, 200);
  assert.equal((await s.call('GET', chat, g)).status, 401);
  assert.equal((await s.call('POST', '/reviews', g, { orderId: O, rating: 5 })).status, 401);
  s.close();
});

test('bad percent-encoding -> 400; missing merchantUserIds tolerated', async () => {
  const s = await start(async () => ({ ...order, merchantUserIds: undefined as any }));
  assert.equal((await s.call('GET', '/chat/%E0%A4%A/messages', as('c1', 'customer'))).status, 400);
  assert.equal((await s.call('GET', chat, as('m1', 'merchant'))).status, 403);
  assert.equal((await s.call('GET', chat, as('c1', 'customer'))).status, 200);
  s.close();
});
