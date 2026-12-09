import http from 'node:http';
import { createApp } from '../app.js';

test('default CORS origins allow both the web container on :80 and the dev server on :8080', async () => {
  const app = createApp({
    env: {
      JWT_SECRET: 's',
      INTERNAL_SERVICE_TOKEN: 'tkn',
      IDENTITY_SERVICE_URL: 'http://127.0.0.1:1',
      RESTAURANT_SERVICE_URL: 'http://127.0.0.1:1',
      ORDER_SERVICE_URL: 'http://127.0.0.1:1',
      PAYMENT_SERVICE_URL: 'http://127.0.0.1:1',
    },
  });
  const srv = await new Promise((r) => {
    const s = http.createServer(app).listen(0, () => r(s));
  });
  try {
    for (const origin of ['http://localhost', 'http://localhost:8080']) {
      const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/v1/auth/login`, {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'POST' },
      });
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
    }
  } finally {
    await new Promise((r) => {
      srv.closeAllConnections?.();
      srv.close(r);
    });
  }
});
