// Bot fleet control: the driver-bot containers subscribe to channels.ctlBots (apps/driver-bot/src/index.js).
import { createClient } from 'redis';
import { channels } from '../../../packages/realtime/src/index.js';
import { snapshot } from '../../e2e/helpers/live.mjs';

export async function setFleet(perContainer, city = 'danang') {
  const r = createClient({ url: process.env.REDIS_URL || 'redis://:redis123@localhost:6379' });
  await r.connect();
  try {
    await r.publish(channels.ctlBots, JSON.stringify({ cmd: 'set-count', city, count: perContainer }));
  } finally {
    await r.quit();
  }
}

/** Wait until >= 98% of n drivers show as not OFFLINE on the admin snapshot. */
export async function waitOnline(adminTok, n, timeoutMs, city = 'danang') {
  const need = Math.floor(n * 0.98);
  const deadline = Date.now() + timeoutMs;
  let online = 0;
  while (Date.now() < deadline) {
    online = (await snapshot(adminTok, city)).drivers.filter((d) => d.status !== 'OFFLINE').length;
    if (online >= need) return online;
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`only ${online}/${n} drivers online after ${timeoutMs} ms`);
}
