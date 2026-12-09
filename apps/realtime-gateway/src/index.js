import { createRedis } from '@foodiego/realtime';
import { createServer } from './server.js';

const redis = createRedis();
const subRedis = createRedis();
const base = process.env.ORDER_SERVICE_URL || 'http://order-service:3003';
const token = process.env.INTERNAL_SERVICE_TOKEN || 'dev-only-internal-token';

async function orderClient(orderId) {
  const r = await fetch(`${base}/internal/orders/${encodeURIComponent(orderId)}`, {
    headers: { 'x-internal-token': token },
    signal: AbortSignal.timeout(2000),
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`order-service ${r.status}`);
  return r.json();
}

const { server } = createServer({
  redis,
  subRedis,
  orderClient,
  jwtSecret: process.env.JWT_SECRET || 'supersecretjwtkey',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:8080')
    .split(',')
    .map((s) => s.trim()),
});
const port = Number(process.env.PORT || 3009);
server.listen(port, () => console.log(`[realtime-gateway] :${port}`));
