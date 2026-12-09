import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadRoadGraph, loadCities, DATA_DIR } from '../src/index.js';

const reg = loadCities(fileURLToPath(new URL('../../../config/cities.json', import.meta.url)));
const [minLat, maxLat, minLng, maxLng] = reg.get('danang').bbox;
const g = loadRoadGraph('danang');

test('graph is cached and big enough', () => {
  assert.equal(loadRoadGraph('danang'), g);
  assert.ok(g.size > 5000);
  assert.ok(DATA_DIR);
});

test('all nodes inside bbox', () => {
  for (let i = 0; i < g.size; i++) {
    const [la, ln] = g.node(i);
    assert.ok(la >= minLat && la <= maxLat && ln >= minLng && ln <= maxLng);
  }
});

test('route Dragon Bridge -> Han Market', () => {
  const r = g.route([16.0611, 108.2272], [16.068, 108.224]);
  assert.ok(r.distanceM >= 500 && r.distanceM <= 3000, String(r.distanceM));
  const set = new Set(Array.from({ length: g.size }, (_, i) => g.node(i).join(',')));
  for (const p of r.polyline) assert.ok(set.has(p.join(',')));
});

test('every node has degree >= 1', () => {
  for (let i = 0; i < g.size; i++) assert.ok(g.adj[i].length >= 1);
});

test('following routes from randomNode stays on graph edges', () => {
  const idx = new Map();
  for (let i = 0; i < g.size; i++) idx.set(g.node(i).join(','), i);
  let steps = 0;
  while (steps < 200) {
    const r = g.route(g.node(g.randomNode()), g.node(g.randomNode()));
    if (!r) continue;
    let prev = null;
    for (const p of r.polyline) {
      const n = idx.get(p.join(','));
      assert.notEqual(n, undefined, 'point is a graph node');
      if (prev !== null)
        assert.ok(
          g.adj[prev].some(([v]) => v === n),
          'consecutive points share an edge',
        );
      prev = n;
      steps++;
    }
  }
});
