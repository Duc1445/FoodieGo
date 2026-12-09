import { haversineM } from '@foodiego/geo';

// Pick pickup/dropoff road nodes 1-5 km apart.
export function pickRidePoints(graph, rng) {
  for (let i = 0; i < 50; i++) {
    const a = graph.node(graph.randomNode(rng));
    const b = graph.node(graph.randomNode(rng));
    const d = haversineM(a, b);
    if (d >= 1000 && d <= 5000)
      return { pickup: { lat: a[0], lng: a[1] }, dropoff: { lat: b[0], lng: b[1] } };
  }
  return null;
}

// customers: [{email,cityId}] of that city. makeHttp(): fresh client. Returns {ok, failed}.
export async function customerBurst({
  cityId,
  count,
  customers,
  graph,
  makeHttp,
  password,
  rng = Math.random,
}) {
  const pool = customers.filter((c) => c.cityId === cityId);
  const res = { ok: 0, failed: 0 };
  if (!pool.length) return res;
  const one = async (i) => {
    const http = makeHttp();
    try {
      await http.login(pool[i % pool.length].email, password);
      const pts = pickRidePoints(graph, rng);
      if (!pts) throw new Error('no points');
      const q = await http.quoteRide(pts.pickup, pts.dropoff);
      await http.createRide({ quoteId: q.quoteId, ...pts, paymentMethod: 'cash' });
      res.ok++;
    } catch {
      res.failed++;
    }
  };
  // ponytail: 20 concurrent; each order re-logs in (50 accounts reused round-robin)
  for (let i = 0; i < count; i += 20) {
    await Promise.all(Array.from({ length: Math.min(20, count - i) }, (_, k) => one(i + k)));
  }
  return res;
}
