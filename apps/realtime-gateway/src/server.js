import http from 'node:http';
import jwt from 'jsonwebtoken';
import { WebSocketServer } from 'ws';
import { channels } from '@foodiego/realtime';

const HB_PATTERN = 'gf:dispatch:hb:*';
const KNOWN_DISPATCHERS = ['dispatch-1', 'dispatch-2'];

/**
 * deps: redis (commands), subRedis (dedicated subscriber connection), orderClient(orderId) -> order|null,
 * jwtSecret, allowedOrigins[], now(). Timings are overridable for tests.
 */
export function createServer({
  redis,
  subRedis,
  orderClient,
  jwtSecret,
  allowedOrigins = ['http://localhost:8080'],
  now = Date.now,
  batchMs = 100, // 10 batched sends/s per admin socket
  pingMs = 15000,
  statusMs = 2000,
}) {
  const roleCount = { admin: 0, driver: 0, customer: 0 };
  let messagesTotal = 0;
  const subs = new Map(); // channel -> Set<client>
  const clients = new Set();

  const server = http.createServer((req, res) => {
    const path = (req.url || '').split('?')[0];
    if (path === '/health')
      return res.writeHead(200, { 'content-type': 'application/json' }).end('{"status":"ok"}');
    if (path === '/metrics') {
      const lines = [
        '# TYPE ws_clients gauge',
        ...Object.entries(roleCount).map(([r, n]) => `ws_clients{role="${r}"} ${n}`),
        '# TYPE ws_messages_total counter',
        `ws_messages_total ${messagesTotal}`,
      ];
      return res
        .writeHead(200, { 'content-type': 'text/plain; version=0.0.4' })
        .end(lines.join('\n') + '\n');
    }
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => (protocols.has('bearer') ? 'bearer' : false),
  });

  server.on('upgrade', (req, socket, head) => {
    const path = (req.url || '').split('?')[0];
    const origin = req.headers.origin;
    if (path !== '/ws' || (origin && !allowedOrigins.includes(origin))) {
      socket.end(
        `HTTP/1.1 ${path !== '/ws' ? '404 Not Found' : '403 Forbidden'}\r\nConnection: close\r\n\r\n`,
      );
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, req));
  });

  const send = (ws, obj) => {
    if (ws.readyState !== ws.OPEN) return;
    messagesTotal++;
    ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
  };

  function subscribe(client, ch) {
    let set = subs.get(ch);
    if (!set) {
      set = new Set();
      subs.set(ch, set);
      subRedis.subscribe(ch).catch(() => {});
    }
    set.add(client);
    client.channels.push(ch);
  }
  function unsubscribe(client) {
    for (const ch of client.channels) {
      const set = subs.get(ch);
      if (!set) continue;
      set.delete(client);
      if (!set.size) {
        subs.delete(ch);
        subRedis.unsubscribe(ch).catch(() => {});
      }
    }
  }

  subRedis.on('message', (ch, raw) => {
    const set = subs.get(ch);
    if (!set) return;
    let type;
    if (ch.startsWith('gf:rt:city:')) {
      try {
        type = JSON.parse(raw).type;
      } catch {
        return;
      }
    }
    for (const c of set) {
      if (c.role === 'admin' && type === 'LocationUpdated') c.buf.push(JSON.parse(raw));
      else send(c.ws, raw);
    }
  });

  async function onConnection(ws, req) {
    const close = (code, reason) => ws.close(code, reason);
    const protos = String(req.headers['sec-websocket-protocol'] || '')
      .split(',')
      .map((s) => s.trim());
    const token = protos[0] === 'bearer' ? protos[1] : undefined;
    let user;
    try {
      user = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch {
      return close(4401, 'unauthorized');
    }
    const role = String(user.role).toLowerCase();
    const q = new URL(req.url, 'http://x').searchParams;
    const client = { ws, role, buf: [], channels: [], alive: true, timers: [] };

    let ch;
    if (role === 'admin') {
      if (!q.get('city')) return close(4400, 'city required');
      ch = channels.city(q.get('city'));
    } else if (role === 'driver') {
      if (q.get('city') || q.get('orderId')) return close(4403, 'forbidden'); // drivers only get their own channel
      ch = channels.driver(user.id);
    } else if (role === 'customer') {
      const orderId = q.get('orderId');
      if (!orderId && q.get('city')) return close(4403, 'forbidden'); // city channels are admin-only
      if (!orderId) return close(4400, 'orderId required');
      let order;
      try {
        order = await orderClient(orderId);
      } catch {
        return close(1013, 'try again later');
      }
      const owner = order && (order.userId ?? order.customerId);
      if (!owner || String(owner) !== String(user.id)) return close(4403, 'forbidden');
      ch = channels.order(orderId);
    } else {
      return close(4403, 'forbidden');
    }
    if (ws.readyState !== ws.OPEN) return; // client left during the order lookup

    clients.add(client);
    roleCount[role]++;
    subscribe(client, ch);

    ws.on('pong', () => {
      client.alive = true;
    });
    client.timers.push(
      setInterval(() => {
        if (!client.alive) return ws.terminate();
        client.alive = false;
        ws.ping();
      }, pingMs),
    );
    if (role === 'admin') {
      client.timers.push(
        setInterval(() => {
          if (client.buf.length) send(ws, { type: 'batch', items: client.buf.splice(0) });
        }, batchMs),
      );
      const pushStatus = async () => {
        try {
          const found = await redis.keys(HB_PATTERN);
          const instances = Object.fromEntries(KNOWN_DISPATCHERS.map((i) => [i, false]));
          for (const k of found) instances[k.slice(HB_PATTERN.length - 1)] = true;
          send(ws, { type: 'DispatcherStatus', instances, ts: now() });
        } catch {
          /* redis blip: next tick retries */
        }
      };
      client.timers.push(setInterval(pushStatus, statusMs));
      pushStatus();
    }
    ws.on('close', () => {
      client.timers.forEach(clearInterval);
      unsubscribe(client);
      clients.delete(client);
      roleCount[role]--;
    });
    ws.on('error', () => {});
  }

  return {
    server,
    close: () =>
      new Promise((resolve) => {
        for (const c of clients) c.ws.terminate();
        wss.close();
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}
