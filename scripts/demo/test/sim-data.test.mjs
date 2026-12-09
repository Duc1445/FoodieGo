import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadRoadGraph, haversineM } from '../../../packages/geo/src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'simdata-'));
const load = (f) => JSON.parse(fs.readFileSync(path.join(out, f), 'utf8'));

before(() => {
  execFileSync('node', [path.join(here, '..', 'generate-realistic-data.js')], {
    env: { ...process.env, DEMO_OUT_DIR: out },
  });
});

test('sim-accounts: 300 danang + 60 hue drivers, 50 customers', () => {
  const s = load('sim-accounts.json');
  const by = (c) => s.drivers.filter((d) => d.cityId === c).length;
  assert.equal(s.drivers.length, 360);
  assert.equal(by('danang'), 300);
  assert.equal(by('hue'), 60);
  assert.equal(s.customers.length, 50);
  assert.equal(s.drivers[0].email, 'bot-dn-001@sim.foodiego.vn');
  const users = load('users.json');
  const bot = users.find((u) => u.email === s.drivers[0].email);
  assert.deepEqual(
    [bot.is_simulated, bot.approval_status, bot.vehicle_type],
    [true, 'APPROVED', 'motorbike'],
  );
  const addrs = load('addresses.json');
  for (const c of s.customers) assert.ok(addrs.find((a) => a.id === c.addressId && a.latitude));
});

test('restaurants and addresses sit on road-graph nodes', () => {
  const places = [...load('restaurants.json'), ...load('addresses.json')];
  for (const p of places) {
    assert.ok(p.city_id && p.latitude && p.longitude, `missing geo on ${p.id}`);
    const g = loadRoadGraph(p.city_id);
    const d = haversineM([p.latitude, p.longitude], g.node(g.nearestNode(p.latitude, p.longitude)));
    assert.ok(d < 1, `${p.id} is ${d} m from a node`);
  }
});

test('4 hue restaurants, each with menu items', () => {
  const hue = load('restaurants.json').filter((r) => r.city_id === 'hue');
  assert.equal(hue.length, 4);
  const menu = load('menu_items.json');
  for (const r of hue) assert.ok(menu.some((m) => m.restaurant_id === r.id));
});

test('legacy accounts keep fixed ids and drivers have vehicles', () => {
  const users = load('users.json');
  const d1 = users.find((u) => u.email === 'driver1@foodiego.com');
  assert.equal(d1.id, '00000000-0000-4000-3333-000000000001');
  assert.equal(d1.vehicle_type, 'motorbike');
  assert.equal(d1.approval_status, 'APPROVED');
});

test('legacy orders are never left in-flight (no city/pickup/driver to drive them)', () => {
  const orders = load('orders.json');
  const inflight = orders.filter((o) => ['SEARCHING_DRIVER', 'ASSIGNED', 'PICKED_UP'].includes(o.status));
  assert.equal(inflight.length, 0);
  const deliveries = load('deliveries.json');
  assert.ok(deliveries.every((d) => d.status === 'delivered' && d.driver_id));
});

test('committed v1 json matches the sim accounts (bots exist in users.json, addresses carry coordinates)', () => {
  const dir = path.join(here, '..', 'data', 'v1');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const sim = read('sim-accounts.json');
  const emails = new Set(read('users.json').map((u) => u.email));
  assert.ok(sim.drivers.every((d) => emails.has(d.email)), 'every sim driver is a seeded user');
  assert.ok(sim.customers.every((c) => emails.has(c.email)), 'every sim customer is a seeded user');
  assert.ok(read('addresses.json').some((a) => a.latitude != null && a.city_id));
});
