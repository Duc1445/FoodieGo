// Internal order-service API (x-internal-token). Errors carry .status and .code (e.g. 409 STALE_FENCING_TOKEN).
export function createOrderClient({ baseUrl, token, fetchFn = fetch, timeoutMs = 5000 }) {
  const call = async (method, path, body) => {
    const res = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers: { 'x-internal-token': token, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json.message || `order-service ${res.status}`);
      err.status = res.status;
      err.code = json.code;
      throw err;
    }
    return json;
  };
  const id = (orderId) => encodeURIComponent(orderId);
  return {
    assign: (orderId, { driverId, fencingToken }) =>
      call('POST', `/internal/orders/${id(orderId)}/assign`, { driverId, fencingToken }),
    fail: (orderId, { reason, fencingToken }) =>
      call('POST', `/internal/orders/${id(orderId)}/fail`, { reason, fencingToken }),
    requeue: (orderId, { reason, fencingToken }) =>
      call('POST', `/internal/orders/${id(orderId)}/requeue`, { reason, fencingToken }),
    flagStuck: (orderId) => call('POST', `/internal/orders/${id(orderId)}/flag-stuck`, {}),
    getOrder: (orderId) => call('GET', `/internal/orders/${id(orderId)}`),
    listSearching: () => call('GET', '/internal/dispatch/searching'),
  };
}
