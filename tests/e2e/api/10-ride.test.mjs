import test from 'node:test';
import assert from 'node:assert/strict';
import { loginAccount } from '../helpers/auth.mjs';
import { gw } from '../helpers/http.mjs';
import { cancelOrder } from '../helpers/fixtures.mjs';
import {
  DANANG,
  HUE,
  adminToken,
  bookRide,
  driverStatus,
  driverTakesOrder,
  quoteRide,
  setBots,
  waitStatus,
} from '../helpers/live.mjs';

test('T11-10a: ride quote, create, offer, accept, pick up, deliver, then rate the driver', { timeout: 120_000 }, async () => {
  await setBots(await adminToken(), DANANG.city, 0);
  const customer = await loginAccount('customer1');

  const { quote, res, order } = await bookRide(customer.token, DANANG.a, DANANG.b);
  assert.equal(quote.cityId, 'danang');
  assert.ok(quote.fareVnd >= 15000 && quote.fareVnd % 1000 === 0, `fare ${quote.fareVnd}`);
  assert.ok(quote.distanceM > 0 && Array.isArray(quote.polyline) && quote.polyline.length > 1);
  assert.equal(res.status, 201, res.text);
  const orderId = order.id || order.orderId;
  const searching = await waitStatus(orderId, ['SEARCHING_DRIVER', 'ASSIGNED'], customer.token);
  assert.equal(searching.serviceType, 'RIDE');

  const { token: driverToken, offer, acceptRes } = await driverTakesOrder('driver1', orderId, DANANG.a);
  assert.equal(offer.serviceType, 'RIDE');
  assert.equal(acceptRes.status, 200, acceptRes.text);
  await waitStatus(orderId, 'ASSIGNED', customer.token);
  assert.equal((await driverStatus(driverToken, orderId, 'PICKED_UP')).status, 200);
  await waitStatus(orderId, 'PICKED_UP', customer.token);
  assert.equal((await driverStatus(driverToken, orderId, 'DELIVERED')).status, 200);
  await waitStatus(orderId, 'DELIVERED', customer.token);

  const review = await gw('POST', '/api/v1/reviews', {
    token: customer.token,
    body: { orderId, rating: 5, comment: 'Lái xe an toàn', target: 'DRIVER' },
  });
  assert.equal(review.status, 201, review.text);
});

test('T11-10b: customer cancels a ride at ASSIGNED', { timeout: 120_000 }, async () => {
  await setBots(await adminToken(), DANANG.city, 0);
  const customer = await loginAccount('customer1');
  const { res, order } = await bookRide(customer.token, DANANG.a, DANANG.b);
  assert.equal(res.status, 201, res.text);
  const orderId = order.id || order.orderId;

  const { acceptRes } = await driverTakesOrder('driver1', orderId, DANANG.a);
  assert.equal(acceptRes.status, 200, acceptRes.text);
  await waitStatus(orderId, 'ASSIGNED', customer.token);

  const cancel = await cancelOrder(customer.token, orderId);
  assert.equal(cancel.status, 200, cancel.text);
  await waitStatus(orderId, 'CANCELLED', customer.token);
});

test('T11-10c: quote across two cities, or into a disabled city, is 400 CITY_NOT_SERVED and creates nothing', async () => {
  const customer = await loginAccount('customer1');
  const res = await quoteRide(customer.token, DANANG.a, HUE.a);
  assert.equal(res.status, 400);
  assert.equal(res.data?.code, 'CITY_NOT_SERVED');
  const hueOnly = await quoteRide(customer.token, HUE.a, HUE.b);
  assert.equal(hueOnly.status, 400, 'Hue is disabled by default');
});
