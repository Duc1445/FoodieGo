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
