// Pure helpers for E2/E3. Active = ASSIGNED or PICKED_UP, as in tests/e2e/api/13-no-double-assign.test.mjs.
const ACTIVE = ['ASSIGNED', 'PICKED_UP'];

/** The Redis offer hash stores expiresAtMs (apps/dispatch-service/src/lua/offer.lua); sent = expiry - timeout. */
export const offerSentAt = (expiresAtMs, offerTimeoutSec = 15) => expiresAtMs - offerTimeoutSec * 1000;

/** driverId -> order ids held while active, for one sample of orders. */
function activeByDriver(orders) {
  const m = new Map();
  for (const o of orders) {
    const d = o.driverId ?? o.driver_id;
    if (d && ACTIVE.includes(String(o.status).toUpperCase())) m.set(d, [...(m.get(d) ?? []), o.id]);
  }
  return m;
}
const conflicts = (orders) => [...activeByDriver(orders).values()].filter((l) => l.length > 1);

/** Most drivers holding two or more active orders at once, over all samples. */
export const maxDriversWithTwoActive = (samples) => Math.max(0, ...samples.map((s) => conflicts(s).length));

/** Most orders sitting on a driver that also holds another active order, over all samples. */
export const doubleAssignedOrders = (samples) =>
  Math.max(0, ...samples.map((s) => conflicts(s).reduce((n, l) => n + l.length, 0)));
