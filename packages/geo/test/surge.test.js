import test from 'node:test';
import assert from 'node:assert/strict';
import { surgeMultiplier } from '../src/surge.js';

const o = { threshold: 1.5, max: 2.5 };
test('surge', () => {
  assert.equal(surgeMultiplier({ searching: 10, available: 100, ...o }), 1);
  const m = surgeMultiplier({ searching: 150, available: 60, ...o });
  assert.ok(m >= 1.25 && m <= 2.5);
  assert.ok(Math.abs(m - 1.51) < 0.02);
  assert.equal(surgeMultiplier({ searching: 5, available: 0, ...o }), 2.5);
  assert.equal(surgeMultiplier({ searching: 0, available: 0, ...o }), 1);
  assert.ok(surgeMultiplier({ searching: 151, available: 100, ...o }) >= 1.25);
  assert.equal(surgeMultiplier({ searching: 9999, available: 1, ...o }), 2.5);
});
