import test from 'node:test';
import assert from 'node:assert/strict';
import { planSlices, stepPerContainer } from '../lib/plan.mjs';

test('planSlices 3000/10/20', () => {
  const { slices, probes } = planSlices({ count: 3000, containers: 10, probes: 20 });
  assert.equal(slices.length, 10); assert.ok(slices.every((s) => s.length === 298));
  assert.equal(probes.length, 20); assert.equal(slices[0][0], 'perf-dn-0001@sim.foodiego.vn');
  assert.equal(new Set([...slices.flat(), ...probes]).size, 3000);
});
test('stepPerContainer', () => {
  assert.deepEqual([500, 1000, 2000, 3000].map((n) => stepPerContainer(n, { containers: 10, probes: 20 })), [48, 98, 198, 298]);
  assert.throws(() => stepPerContainer(505, { containers: 10, probes: 20 }));
});
