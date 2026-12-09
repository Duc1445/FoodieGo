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

test('randomNode never in the sea', () => {
  for (let i = 0; i < 200; i++) {
    const [la, ln] = g.node(g.randomNode());
    assert.ok(la >= minLat && la <= maxLat && ln >= minLng && ln <= maxLng);
    assert.ok(!(ln > 108.255 && la < 16.1));
  }
});
