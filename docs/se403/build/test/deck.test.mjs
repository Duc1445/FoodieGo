import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateSlide, resultsRows, checkFigures } from '../build_deck.mjs';

test('title over 60 chars is rejected', () =>
  assert.ok(validateSlide({ n: 3, layout: 'cards', title: 'x'.repeat(61), cards: [{ head: 'a', body: 'b' }] }).length > 0));
test('unknown layout is rejected', () => assert.ok(validateSlide({ n: 1, layout: 'fancy', title: 't' }).length > 0));
test('results rows come from json', () => {
  const r = JSON.parse(fs.readFileSync('tests/perf/test/fixtures/results.sample.json', 'utf8'));
  const rows = resultsRows(r, ['E1']);
  assert.equal(rows.length, 1);
  assert.match(rows[0][3], /^(Met|Not met)$/);
});
test('missing experiment is Not run / Not met', () => {
  const r = JSON.parse(fs.readFileSync('tests/perf/test/fixtures/results.sample.json', 'utf8'));
  assert.deepEqual(resultsRows({ E1: r.E1 }, ['E5'])[0], ['E5 Chat failure (QA-05)', '≥ 99.9% of orders succeed', 'Not run', 'Not met']);
});
test('figure not found names its slide', () => {
  const e = checkFigures([{ n: 7, image: 'figures/nope.png' }, { n: 8, image: ['figures/c4-l1-context.png'] }]);
  assert.equal(e.length, 1);
  assert.match(e[0], /^slide 7: figure not found/);
});
test('captions must match images and stay short', () => {
  const base = { n: 20, layout: 'screens', title: 't', section: 's', notes: 'n', image: ['a.png', 'b.png'] };
  assert.equal(validateSlide({ ...base, captions: ['a', 'b'] }).length, 0);
  assert.ok(validateSlide({ ...base, captions: ['a'] }).length > 0);
  assert.ok(validateSlide({ ...base, captions: ['a', 'x'.repeat(41)] }).length > 0);
});
