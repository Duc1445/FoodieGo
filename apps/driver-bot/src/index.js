import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createRedis, channels } from '@foodiego/realtime';
import { loadCities, loadRoadGraph } from '@foodiego/geo';
import { Bot } from './bot.js';
import { Fleet } from './fleet.js';
import { customerBurst } from './customer-burst.js';
import { makeHttp, makeWs } from './http.js';

const env = process.env;
const API = `${env.GATEWAY_URL || 'http://gateway:3000'}/api/v1`;
const WS_URL = `${env.REALTIME_URL || 'ws://realtime-gateway:3009'}/ws`;
const PASSWORD = env.SIM_PASSWORD || '123456';
const accountsFile =
  env.SIM_ACCOUNTS_FILE || path.resolve('scripts/demo/data/v1/sim-accounts.json');
const accounts = JSON.parse(fs.readFileSync(accountsFile, 'utf8'));
const cities = loadCities(env.CITIES_FILE || path.resolve('config/cities.json'));
const wsFactory = makeWs(WebSocket, WS_URL);

const fleet = new Fleet({
  accounts: accounts.drivers,
  makeBot: (a) =>
    new Bot({
      email: a.email,
      password: PASSWORD,
      cityId: a.cityId,
      graph: loadRoadGraph(a.cityId),
      http: makeHttp(API),
      ws: wsFactory,
    }),
  burst: (city, count) =>
    customerBurst({
      cityId: city,
      count,
      customers: accounts.customers,
      graph: loadRoadGraph(city),
      makeHttp: () => makeHttp(API),
      password: PASSWORD,
    }).then((r) => console.log(`[burst] ${city}: ${r.ok} ok, ${r.failed} failed`)),
});

fleet.setEnabledCities(cities.enabled().map((c) => c.id));
fleet.setCount('danang', Number(env.BOTS_DANANG ?? 0));
fleet.setCount('hue', Number(env.BOTS_HUE ?? 0));

// Bots only run in enabled cities; re-check every 2 s.
setInterval(() => {
  if (cities.reloadIfChanged()) fleet.setEnabledCities(cities.enabled().map((c) => c.id));
}, 2000);

const sub = createRedis(env.REDIS_URL);
await sub.subscribe(channels.ctlBots);
sub.on('message', (_ch, raw) => {
  let m;
  try {
    m = JSON.parse(raw);
  } catch {
    return;
  }
  console.log('[ctl]', raw);
  if (m.cmd === 'set-count') fleet.setCount(m.city, Number(m.count));
  else if (m.cmd === 'dead-zone') fleet.deadZone(m.city, m.count, m.seconds);
  else if (m.cmd === 'peak') fleet.peak(m.city, m.fraction ?? 0.8, m.orders ?? 150);
  else if (m.cmd === 'peak-end') fleet.peakEnd(m.city);
  else if (m.cmd === 'burst') fleet.burst(m.city, Number(m.count));
});
console.log('driver-bot ready');
