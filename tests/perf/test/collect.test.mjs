import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDockerStatsLine, matchProbeLatency, dirtyReasons } from '../lib/collect.mjs';

test('docker stats line', () => {
  const l = '{"Name":"foodiego-location-service","CPUPerc":"37.5%","MemUsage":"1.2GiB / 7.6GiB"}';
  assert.deepEqual(parseDockerStatsLine(l), { name: 'foodiego-location-service', cpuPct: 37.5, memMb: 1228.8 });
});
test('docker stats line units', () => {
  const mem = (u) => parseDockerStatsLine(`{"Name":"x","CPUPerc":"0.00%","MemUsage":"${u} / 1GiB"}`).memMb;
  assert.equal(mem('512.3MiB'), 512.3);
  assert.equal(mem('2048KiB'), 2);
  assert.equal(mem('0B'), 0);
});
test('probe latency uses only runner clocks', () => {
  const sent = new Map([['d1:16.0544001', 1000]]);
  assert.equal(matchProbeLatency(sent, { driverId: 'd1', lat: 16.0544001 }, 1180), 180);
  assert.equal(matchProbeLatency(sent, { driverId: 'd2', lat: 16.0544001 }, 1180), null);
});
test('dirty start is reported', () => {
  assert.deepEqual(dirtyReasons({ activeOrders: [], gitStatusLines: [] }), []);
  assert.equal(dirtyReasons({ activeOrders: [{ id: 'o1', status: 'ASSIGNED' }, { id: 'o2', status: 'DELIVERED' }],
    gitStatusLines: [' M config/cities.json'] }).length, 2);
});
