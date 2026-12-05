// Circuit breaker + 800 ms total deadline for chat-review-service calls.
export function createChatProxy({
  url,
  internalToken,
  timeoutMs = 800,
  threshold = 3,
  resetMs = 5000,
}) {
  const b = { state: 'closed', failures: 0, openedAt: 0, trial: false };

  const allow = () => {
    if (b.state === 'open' && Date.now() - b.openedAt >= resetMs) b.state = 'half-open';
    if (b.state === 'closed') return true;
    if (b.state === 'half-open' && !b.trial) return (b.trial = true);
    return false;
  };
  const record = (ok) => {
    b.trial = false;
    if (ok) {
      b.state = 'closed';
      b.failures = 0;
      return;
    }
    b.failures += 1;
    if (b.state === 'half-open' || b.failures >= threshold) {
      b.state = 'open';
      b.openedAt = Date.now();
    }
  };

  const degraded = (res) =>
    res.status(503).json({ success: false, code: 'CHAT_DEGRADED', breaker: b.state });

  const handler = async (req, res) => {
    if (!allow()) return degraded(res);
    try {
      // Public GET /reviews* arrives without a JWT: forward as anonymous guest.
      const headers = {
        'x-internal-token': internalToken,
        'x-user-id': 'anonymous',
        'x-user-role': 'guest',
      };
      for (const h of ['x-user-id', 'content-type'])
        if (req.headers[h]) headers[h] = req.headers[h];
      if (req.headers['x-user-role'])
        headers['x-user-role'] = req.headers['x-user-role'].toLowerCase(); // chat-review expects lowercase roles
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      const up = await fetch(url + req.originalUrl.replace(/^\/api\/v1/, ''), {
        method: req.method,
        headers,
        body: hasBody && req.body ? JSON.stringify(req.body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const buf = Buffer.from(await up.arrayBuffer()); // inside the same deadline
      if (up.status >= 500) throw new Error('chat upstream 5xx');
      record(true);
      res
        .status(up.status)
        .set('content-type', up.headers.get('content-type') || 'application/json')
        .send(buf);
    } catch {
      record(false);
      degraded(res);
    }
  };

  return { handler, state: () => b.state };
}
