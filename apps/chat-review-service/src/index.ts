import pg from 'pg';
import { createApp, httpOrderLookup, DEFAULT_TOKEN } from './app.js';
import { pgStore } from './store.js';

const token = process.env.INTERNAL_SERVICE_TOKEN || DEFAULT_TOKEN;
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://foodiego:foodiego123@localhost:5432/foodiego',
});
const app = createApp({
  store: pgStore(pool),
  lookupOrder: httpOrderLookup(process.env.ORDER_SERVICE_URL || 'http://order-service:3003', token),
  internalToken: token,
});
const port = Number(process.env.PORT || 3006);
app.listen(port, () => console.log(`[chat-review-service] listening on ${port}`));
