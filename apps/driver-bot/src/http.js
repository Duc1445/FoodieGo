// Thin fetch client for the public gateway API; one instance per account (holds its JWT).
export function makeHttp(base, fetchFn = globalThis.fetch) {
  let token;
  const call = async (method, path, body) => {
    const res = await fetchFn(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok)
      throw Object.assign(new Error(json.message || res.statusText), {
        status: res.status,
        code: json.code,
      });
    return json;
  };
  return {
    async login(email, password) {
      const r = await call('POST', '/auth/login', { email, password });
      token = r.data.token;
      return r.data;
    },
    online: () => call('POST', '/location/online'),
    offline: () => call('POST', '/location/offline'),
    ping: (p) => call('POST', '/location/ping', p),
    acceptOffer: (orderId) => call('POST', `/dispatch/offers/${orderId}/accept`),
    driverStatus: (orderId, status) => call('POST', `/orders/${orderId}/driver-status`, { status }),
    quoteRide: (pickup, dropoff) => call('POST', '/rides/quote', { pickup, dropoff }),
    createRide: (data) => call('POST', '/rides', data),
  };
}

// Node WebSocket factory: bearer subprotocol, fixed-delay reconnect until closed.
export function makeWs(WebSocket, url) {
  return (token, onMessage) => {
    let sock;
    let closed = false;
    const open = () => {
      sock = new WebSocket(url, ['bearer', token]);
      sock.on('message', (d) => {
        try {
          onMessage(JSON.parse(String(d)));
        } catch {
          /* ignore malformed frame */
        }
      });
      sock.on('error', () => {});
      sock.on('close', () => {
        if (!closed) setTimeout(open, 3000);
      });
    };
    open();
    return {
      close() {
        closed = true;
        sock?.close();
      },
    };
  };
}
