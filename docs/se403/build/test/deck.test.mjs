import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import yaml from 'js-yaml';
import { validateSlide, resultsRows, checkFigures, nb } from '../build_deck.mjs';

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

// ---- slides.yaml as a whole ----
const SE403 = new URL('../../', import.meta.url);
const slides = yaml.loadAll(fs.readFileSync(new URL('slides.yaml', SE403), 'utf8')).filter(Boolean);

test('slides.yaml: every slide is valid and every figure exists', () =>
  assert.deepEqual(slides.flatMap(validateSlide).concat(checkFigures(slides)), []));
test('slides.yaml: numbered 1..N, then A1..Am, and "slide N" in notes points at a main slide', () => {
  const main = slides.filter((s) => typeof s.n === 'number'), app = slides.filter((s) => typeof s.n === 'string');
  assert.deepEqual(main.map((s) => s.n), main.map((_, i) => i + 1));
  assert.deepEqual(app.map((s) => s.n), app.map((_, i) => `A${i + 1}`));
  assert.equal(slides.indexOf(app[0]), main.length, 'appendix follows the main slides');
  for (const s of slides) for (const m of s.notes.matchAll(/slide (\d+)/g)) assert.ok(Number(m[1]) <= main.length, `slide ${s.n}: notes name slide ${m[1]}`);
});
test('slides.yaml: has an ADR slide and an ATAM slide before the results', () => {
  const at = (re) => slides.findIndex((s) => re.test(`${s.title} ${JSON.stringify(s.table ?? '')}`));
  const results = slides.findIndex((s) => s.layout === 'results');
  assert.ok(at(/ADR-001/) >= 0 && at(/ADR-001/) < results);
  assert.ok(at(/ATAM/) >= 0 && at(/ATAM/) < results);
});
test('slide figures are drawn for the 11.93 x 4.95 in diagram box at 120 px per inch', () => {
  const files = slides.flatMap((s) => [].concat(s.image ?? [])).filter((f) => f.startsWith('figures/slides/'));
  assert.ok(files.length >= 6);
  for (const f of files) {
    const b = fs.readFileSync(new URL(f, SE403));
    assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1432, 594], f);
  }
});

// ---- text rules ----
test('nbsp keeps a number with its unit and a comparison sign with its number', () => {
  assert.equal(nb('recovery within 10 s (p95)'), 'recovery within 10 s (p95)');
  assert.equal(nb('p95 ≤ 2 s'), 'p95 ≤ 2 s');
  assert.equal(nb('5 min and 15 min'), '5 min and 15 min');
  assert.equal(nb('in 5 seconds, 3 services'), 'in 5 seconds, 3 services');
});
test('results: sub-second values in ms, counts agree with the noun', () => {
  const e4 = (replayMs, leaks, changes = 0) => resultsRows({ E4: { replayMs, hue: { codeChanges: changes, crossCityLeaks: leaks }, met: false } }, ['E4'])[0][2];
  assert.equal(e4(38, 1), 'Replay 38 ms; 0 code changes; 1 leak');
  assert.equal(e4(1234, 2, 1), 'Replay 1.2 s; 1 code change; 2 leaks');
  const e3 = (n) => resultsRows({ E3: { doubleAssignedOrders: n, reclaimMs: 251, settledWithinS: 63.9, met: false } }, ['E3'])[0][2];
  assert.equal(e3(1), '1 double; reclaim 251 ms; settled 63.9 s');
  assert.equal(e3(0), '0 doubles; reclaim 251 ms; settled 63.9 s');
});
test('table colw needs one width per column', () => {
  const t = (colw) => ({ n: 1, layout: 'table', title: 't', section: 's', notes: 'n', table: { header: ['a', 'b'], rows: [['1', '2']], colw } });
  assert.equal(validateSlide(t([3, 9])).length, 0);
  assert.ok(validateSlide(t([3])).length > 0);
});
