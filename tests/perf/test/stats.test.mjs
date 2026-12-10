import test from 'node:test';
import assert from 'node:assert/strict';
import { percentiles, summarizeStatuses } from '../lib/stats.mjs';

test('percentiles nearest-rank', () => {
  const v = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.deepEqual(percentiles(v), { n: 100, p50: 50, p95: 95, p99: 99, max: 100 });
  assert.deepEqual(percentiles([]), { n: 0, p50: null, p95: null, p99: null, max: null });
});
test('summarizeStatuses keeps 429 apart', () => {
  assert.deepEqual(summarizeStatuses([202, 202, 429, 403, 503, 0]),
    { ok2xx: 2, r429: 1, r4xx: 1, r5xx: 1, other: 1, total: 6 });
});
