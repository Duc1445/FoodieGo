import test from 'node:test';
import assert from 'node:assert/strict';
import { replayBatch, countCrossCity, countIdLeaks } from '../lib/deadzone-math.mjs';

test('replay batch has 15 ordered points on the route', () => {
  const b = replayBatch([[16.05, 108.2], [16.06, 108.21]], 15, 100_000, 3000);
  assert.equal(b.pings.length, 15);
  assert.equal(b.pings.at(-1).recordedAtMs, 100_000);
  assert.ok(b.pings.every((p, i) => i === 0 || p.recordedAtMs - b.pings[i - 1].recordedAtMs === 3000));
});
test('replay points lie on the segment and are evenly spaced', () => {
  const b = replayBatch([[16.05, 108.2], [16.06, 108.21]], 15, 100_000, 3000);
  for (const p of b.pings) assert.ok(Math.abs((p.lat - 16.05) / 0.01 - (p.lng - 108.2) / 0.01) < 1e-9);
  const d = b.pings.slice(1).map((p, i) => p.lat - b.pings[i].lat);
  assert.ok(d.every((x) => Math.abs(x - d[0]) < 1e-9));
});
test('replay follows a bent polyline', () => {
  const b = replayBatch([[0, 0], [0, 1], [1, 1]], 4, 0, 1000);
  assert.deepEqual(b.pings.map((p) => [p.lat, p.lng]), [[0, 0.5], [0, 1], [0.5, 1], [1, 1]]);
});
test('cross-city items are counted', () =>
  assert.equal(countCrossCity([{ cityId: 'danang' }, { cityId: 'hue' }, {}], 'danang'), 1));
test('id leaks count distinct foreign drivers', () =>
  assert.equal(countIdLeaks([{ driverId: 'h1' }, { driverId: 'h1' }, { driverId: 'd1' }], new Set(['h1'])), 1));
