import { CONFIG } from './config.mjs';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function unwrap(body) {
  if (body === null || body === undefined) return body;
  if (typeof body !== 'object') return body;
  if ('data' in body && body.data !== undefined) return body.data;
  if ('order' in body && body.order !== undefined) return body.order;
  if ('payment' in body && body.payment !== undefined) return body.payment;
  if ('delivery' in body && body.delivery !== undefined) return body.delivery;
  if ('review' in body && body.review !== undefined) return body.review;
  return body;
}

export function extractErrorCode(body) {
  if (!body || typeof body !== 'object') return '';
  return String(
    body.error ||
      body.code ||
      body.data?.error ||
      body.data?.code ||
      body.message ||
      ''
  );
}

export async function request(baseUrl, urlPath, options = {}) {
  const {
    method = 'GET',
    token,
    headers = {},
    body,
    timeoutMs = 10_000,
    contentType = 'application/json',
  } = options;

  const finalHeaders = { ...headers };
  if (token) {
    finalHeaders.Authorization = `Bearer ${token}`;
  }

  let payloadBody;
  if (body !== undefined) {
    if (typeof body === 'string' || Buffer.isBuffer(body)) {
      payloadBody = body;
      if (!finalHeaders['Content-Type'] && !finalHeaders['content-type'] && contentType) {
        finalHeaders['Content-Type'] = contentType;
      }
    } else {
      payloadBody = JSON.stringify(body);
      if (!finalHeaders['Content-Type'] && !finalHeaders['content-type']) {
        finalHeaders['Content-Type'] = 'application/json';
      }
    }
  }

  const startedAt = performance.now();
  try {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: finalHeaders,
      body: payloadBody,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return {
      status: res.status,
      ok: res.ok,
      headers: res.headers,
      text,
      data,
      ms: performance.now() - startedAt,
    };
  } catch (err) {
    return {
      status: 0,
      ok: false,
      headers: new Headers(),
      text: '',
      data: { error: err?.name === 'TimeoutError' ? 'TIMEOUT' : err?.message || 'FETCH_ERROR' },
      ms: performance.now() - startedAt,
      networkError: err,
    };
  }
}

export function gw(method, urlPath, opts = {}) {
  return request(CONFIG.GATEWAY_URL, urlPath, { method, ...opts });
}

export async function waitFor(fn, { timeoutMs = 15_000, intervalMs = 120, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastResult;
  let lastError;
  while (Date.now() < deadline) {
    try {
      lastResult = await fn();
      if (lastResult) return lastResult;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }
  const detail = lastError ? ` (last error: ${lastError.message})` : ` (last value: ${JSON.stringify(lastResult)})`;
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}${detail}`);
}

export function computeLatencyStats(samples) {
  if (!samples.length) {
    return { count: 0, minMs: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (pct) => {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
    return Number(sorted[idx].toFixed(2));
  };
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    minMs: Number(sorted[0].toFixed(2)),
    avgMs: Number((sum / sorted.length).toFixed(2)),
    p50Ms: pick(50),
    p95Ms: pick(95),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
  };
}
