import test from 'node:test';
import assert from 'node:assert/strict';
import { offerSentAt, maxDriversWithTwoActive, doubleAssignedOrders } from '../lib/dispatch-math.mjs';

test('offer sent time from expiresAt', () => assert.equal(offerSentAt(50_000, 15), 35_000));
test('two active orders on one driver are counted', () => {
  const s = [[{ id: 'o1', driverId: 'd1', status: 'ASSIGNED' }, { id: 'o2', driverId: 'd1', status: 'PICKED_UP' }],
             [{ id: 'o3', driverId: 'd2', status: 'ASSIGNED' }]];
  assert.equal(maxDriversWithTwoActive(s), 1);
  assert.equal(doubleAssignedOrders(s), 2);
});
test('finished orders and driverless orders are not active', () => {
  const s = [[{ id: 'o1', driverId: 'd1', status: 'DELIVERED' }, { id: 'o2', driverId: 'd1', status: 'ASSIGNED' },
              { id: 'o3', driverId: null, status: 'ASSIGNED' }, { id: 'o4', driver_id: null, status: 'ASSIGNED' }]];
  assert.equal(maxDriversWithTwoActive(s), 0);
  assert.equal(maxDriversWithTwoActive([]), 0);
});

import { routeFrame } from '../lib/collect.mjs';
test('batch items and bare frames both reach their handlers', () => {
  const got = [];
  const h = new Map([['LocationUpdated', [(i) => got.push(['loc', i.driverId])]], ['OrderStatusChanged', [(i, r) => got.push(['ord', i.orderId, r])]]]);
  routeFrame({ type: 'batch', items: [{ type: 'LocationUpdated', driverId: 'd1' }] }, h, 5);
  routeFrame({ type: 'OrderStatusChanged', orderId: 'o1', to: 'ASSIGNED' }, h, 7);
  routeFrame({ type: 'SurgeUpdated' }, h, 8);
  assert.deepEqual(got, [['loc', 'd1'], ['ord', 'o1', 7]]);
});
