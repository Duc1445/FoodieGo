import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCities } from '../src/cities.js';

const SRC = new URL('../../../config/cities.json', import.meta.url);

test('cities registry', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'geo-')), 'cities.json');
  fs.copyFileSync(SRC, f);
  const reg = loadCities(f);
  assert.equal(reg.isInCity('danang', 16.0544, 108.2022), true);
  assert.equal(reg.cityForPoint(16.4637, 107.5909), null);
  assert.deepEqual(
    reg.enabled().map((c) => c.id),
    ['danang'],
  );
  reg.setEnabled('hue', true);
  // simulate another process editing the file
  const other = loadCities(f);
  other.setEnabled('hue', false);
  const t = new Date(Date.now() + 5000);
  fs.utimesSync(f, t, t);
  reg.reloadIfChanged();
  assert.equal(reg.cityForPoint(16.4637, 107.5909), null);
  other.setEnabled('hue', true);
  const t2 = new Date(Date.now() + 10000);
  fs.utimesSync(f, t2, t2);
  assert.equal(reg.reloadIfChanged(), true);
  assert.equal(reg.cityForPoint(16.4637, 107.5909), 'hue');
});
