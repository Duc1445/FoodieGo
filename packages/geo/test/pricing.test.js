import test from 'node:test';
import assert from 'node:assert/strict';
import { quote } from '../src/pricing.js';

const dn = { baseFareVnd: 15000, baseKm: 2, perKmVnd: 5000 };
test('quote', () => {
  assert.equal(quote({ city: dn, distanceM: 1500, surge: 1 }).fareVnd, 15000);
  assert.equal(quote({ city: dn, distanceM: 4200, surge: 1 }).fareVnd, 26000);
  assert.equal(quote({ city: dn, distanceM: 4200, surge: 1.5 }).fareVnd, 39000);
  assert.equal(quote({ city: dn, distanceM: 4200, surge: 1 }).km, 4.2);
});
