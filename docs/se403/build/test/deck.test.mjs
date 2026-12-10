import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateSlide, resultsRows } from '../build_deck.mjs';

test('title over 60 chars is rejected', () =>
  assert.ok(validateSlide({ n: 3, layout: 'cards', title: 'x'.repeat(61), cards: [{ head: 'a', body: 'b' }] }).length > 0));
test('unknown layout is rejected', () => assert.ok(validateSlide({ n: 1, layout: 'fancy', title: 't' }).length > 0));
test('results rows come from json', () => {
  const r = JSON.parse(fs.readFileSync('tests/perf/test/fixtures/results.sample.json', 'utf8'));
  const rows = resultsRows(r, ['E1']);
  assert.equal(rows.length, 1);
  assert.match(rows[0][3], /^(Met|Not met)$/);
});
