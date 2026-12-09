import http from 'node:http';
import crypto from 'node:crypto';
import type { Store } from './store.js';

export interface OrderInfo {
  orderId: string; status: string; customerId: string; driverId: string | null; restaurantId: string | null; merchantUserIds: string[];
  serviceType?: string;
}
/** resolves null on 404, throws when order-service is unreachable/erroring */
export type OrderLookup = (orderId: string) => Promise<OrderInfo | null>;

export const DEFAULT_TOKEN = 'dev-only-internal-token';
const ROLES = ['customer', 'driver', 'merchant', 'admin'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function httpOrderLookup(baseUrl: string, token: string): OrderLookup {
  return async (orderId) => {
    const r = await fetch(`${baseUrl}/internal/orders/${encodeURIComponent(orderId)}`, {
      headers: { 'x-internal-token': token },
      signal: AbortSignal.timeout(2000),
    });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`order-service ${r.status}`);
    const o = (await r.json()) as any;
    // order-service exposes the buyer as customerId and/or userId
    return { ...o, customerId: o.customerId ?? o.userId } as OrderInfo;
  };
}

function safeEq(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function readJson(req: http.IncomingMessage): Promise<any> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 64 * 1024) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('bad json'), { status: 400 }); }
}

export function createApp(opts: { store: Store; lookupOrder: OrderLookup; internalToken?: string; nodeEnv?: string }) {
  const { store, lookupOrder } = opts;
  const token = opts.internalToken || process.env.INTERNAL_SERVICE_TOKEN || DEFAULT_TOKEN;
  if ((opts.nodeEnv ?? process.env.NODE_ENV) === 'production' && token === DEFAULT_TOKEN) {
    throw new Error('INTERNAL_SERVICE_TOKEN must be set in production');
  }

  return http.createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const fail = (status: number, code: string, message?: string) =>
      send(status, { success: false, error: code, message: message ?? code });
    try {
      const url = new URL(req.url || '/', 'http://x');
      const path = url.pathname.replace(/^\/api\/v1(?=\/)/, '').replace(/\/+$/, '') || '/';
      if (req.method === 'GET' && path === '/health') return send(200, { status: 'ok', service: 'chat-review-service' });

      if (!safeEq(String(req.headers['x-internal-token'] ?? ''), token)) return fail(401, 'UNTRUSTED_CALLER');
      const userId = String(req.headers['x-user-id'] ?? '').trim();
      const role = String(req.headers['x-user-role'] ?? '');
      // Web uses /reviews/restaurant/:id; /reviews?restaurantId= is the same list.
      const byRestaurant = path.match(/^\/reviews\/restaurant\/([^/]+?)(\/rating)?$/);
      const isList = req.method === 'GET' && (path === '/reviews' || !!byRestaurant);
      const publicList = isList && role === 'guest';
      if (!userId || !(ROLES.includes(role) || publicList)) return fail(401, 'UNAUTHENTICATED');

      // Public review list (gateway still forwards identity headers)
      if (isList) {
        const restaurantId = byRestaurant ? byRestaurant[1] : url.searchParams.get('restaurantId') || '';
        if (!UUID.test(restaurantId)) return fail(400, 'INVALID_RESTAURANT_ID');
        if (byRestaurant?.[2]) return send(200, { success: true, data: await store.rating(restaurantId) });
        const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '10', 10) || 10, 1), 100);
        const page = Math.max(parseInt(url.searchParams.get('page') || '1', 10) || 1, 1);
        return send(200, { success: true, data: await store.listReviews(restaurantId, limit, (page - 1) * limit) });
      }

      const byDriver = req.method === 'GET' ? path.match(/^\/reviews\/driver\/([^/]+)$/) : null;
      if (byDriver) {
        const driverId = decodeURIComponent(byDriver[1]);
        if (!UUID.test(driverId)) return fail(400, 'INVALID_DRIVER_ID');
        const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '10', 10) || 10, 1), 100);
        const page = Math.max(parseInt(url.searchParams.get('page') || '1', 10) || 1, 1);
        const [data, rating] = await Promise.all([store.listDriverReviews(driverId, limit, (page - 1) * limit), store.driverRating(driverId)]);
        return send(200, { success: true, data, rating });
      }

      const byOrder = req.method === 'GET' ? path.match(/^\/reviews\/order\/([^/]+)$/) : null;
      if (byOrder) {
        if (!UUID.test(byOrder[1])) return fail(400, 'INVALID_ORDER_ID');
        const review = await store.reviewByOrder(byOrder[1]);
        return review ? send(200, { success: true, data: review }) : fail(404, 'REVIEW_NOT_FOUND');
      }

      const chat = path.match(/^\/chat\/([^/]+)\/messages$/);
      const isPostReview = req.method === 'POST' && path === '/reviews';
      if (!(chat && (req.method === 'GET' || req.method === 'POST')) && !isPostReview) return fail(404, 'NOT_FOUND');
      // Role first, so a wrong role cannot probe which order ids exist.
      if (isPostReview && role !== 'customer') return fail(403, 'FORBIDDEN');

      const body = req.method === 'POST' ? await readJson(req) : {};
      let orderId: string;
      try { orderId = chat ? decodeURIComponent(chat[1]) : String(body.orderId ?? ''); }
      catch { return fail(400, 'INVALID_ORDER_ID'); }
      if (!UUID.test(orderId)) return fail(400, 'INVALID_ORDER_ID');

      let order: OrderInfo | null;
      try { order = await lookupOrder(orderId); }
      catch { return fail(503, 'ORDER_LOOKUP_UNAVAILABLE'); }
      if (!order) return fail(404, 'ORDER_NOT_FOUND');

      if (isPostReview) {
        if (order.customerId !== userId) return fail(403, 'FORBIDDEN');
        if (order.status !== 'DELIVERED') return fail(409, 'ORDER_NOT_DELIVERED');
        const isRide = order.serviceType === 'RIDE';
        const target = isRide ? 'DRIVER' : 'RESTAURANT';
        if (body.target != null && body.target !== target) return fail(400, 'INVALID_TARGET');
        if (isRide && !order.driverId) return fail(409, 'NO_DRIVER');
        const rating = body.rating;
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail(400, 'INVALID_RATING');
        const comment = body.comment == null ? null : String(body.comment);
        if (comment !== null && comment.length > 2000) return fail(400, 'INVALID_COMMENT');
        const review = await store.addReview({
          userId, orderId, rating, comment, targetType: target,
          restaurantId: isRide ? null : order.restaurantId, driverId: isRide ? order.driverId : null,
        });
        if (!review) return fail(409, 'REVIEW_ALREADY_EXISTS');
        return send(201, { success: true, data: review });
      }

      // RIDE orders have no merchant: only the customer and the driver may chat.
      if (order.serviceType === 'RIDE' && role === 'merchant') return fail(403, 'FORBIDDEN');
      const participant = order.customerId === userId || order.driverId === userId || (order.merchantUserIds ?? []).includes(userId);
      if (!participant && role !== 'admin') return fail(403, 'FORBIDDEN');
      if (req.method === 'GET') {
        const messages = await store.listMessages(orderId);
        return send(200, { success: true, data: messages, messages });
      }
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (text.length < 1 || text.length > 1000) return fail(400, 'INVALID_MESSAGE');
      const message = await store.addMessage({ orderId, senderId: userId, senderRole: role, text });
      return send(201, { success: true, data: message, message });
    } catch (err: any) {
      if (err?.status) return fail(err.status, err.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST');
      console.error('[chat-review] error', err);
      return fail(500, 'INTERNAL_ERROR');
    }
  });
}
