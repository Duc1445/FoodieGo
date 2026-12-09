import * as pw from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const P = (pw as unknown as { default?: typeof pw }).default ?? pw;
export const expect = P.expect;
export const base = P.test;

export const WEB_URL = (process.env.WEB_URL || 'http://localhost').replace(/\/+$/, '');
export const GATEWAY_URL = (process.env.GATEWAY_URL || 'http://localhost:3000').replace(/\/+$/, '');
export const GRAFANA_URL = (process.env.GRAFANA_URL || 'http://localhost:3100').replace(/\/+$/, '');
export const PASSWORD = process.env.DEMO_PASSWORD || '123456';
export const EVIDENCE_DIR = path.resolve(process.env.EVIDENCE_DIR || path.join(HERE, '../../../docs/e2e-evidence/2026-12-09'));

export interface Actor {
  page: Page;
  ctx: BrowserContext;
  /** Full-page screenshot named NN-<name>.png in the flow folder (NN counts per flow). */
  shot: (name: string) => Promise<void>;
}

/** Per-flow recorder: every actor (browser context) gets its own video + trace; screenshots share one counter. */
export class Flow {
  readonly dir: string;
  private n = 0;
  private actors: { name: string; ctx: BrowserContext; page: Page }[] = [];
  readonly notes: string[] = [];

  constructor(readonly name: string, private browser: Browser) {
    this.dir = path.join(EVIDENCE_DIR, name);
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
  }

  note(text: string) { this.notes.push(text); fs.writeFileSync(path.join(this.dir, 'NOTES.md'), this.notes.map((t) => `- ${t}`).join('\n') + '\n'); }

  async actor(name: string, opts: { viewport?: { width: number; height: number } } = {}): Promise<Actor> {
    const ctx = await this.browser.newContext({
      viewport: opts.viewport ?? { width: 1366, height: 800 },
      recordVideo: { dir: path.join(this.dir, `.video-${name}`), size: { width: 1366, height: 800 } },
      baseURL: WEB_URL,
      permissions: [],
    });
    // trace:'on' in the config may already have started tracing on this context
    await ctx.tracing.start({ screenshots: true, snapshots: true, sources: false });
    // External images and map tiles are unreachable in the sandbox and would only stall screenshots.
    await ctx.route(/(tile\.openstreetmap\.org|picsum\.photos|images\.unsplash\.com|fonts\.(googleapis|gstatic)\.com)/, (r) => r.abort());
    const page = await ctx.newPage();
    this.actors.push({ name, ctx, page });
    const shot = async (label: string) => {
      this.n += 1;
      const file = `${String(this.n).padStart(2, '0')}-${name === 'main' ? '' : `${name}-`}${label}.png`;
      await page.screenshot({ path: path.join(this.dir, file), fullPage: true });
    };
    return { page, ctx, shot };
  }

  /** Stop traces, close contexts and move video / trace next to the screenshots. Always call (also on failure). */
  async finish() {
    for (const [i, a] of this.actors.entries()) {
      const suffix = i === 0 ? '' : `-${a.name}`;
      const video = a.page.video();
      const guard = <T,>(p: Promise<T>, ms = 60_000) => Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]).catch(() => undefined);
      await guard(a.ctx.tracing.stop({ path: path.join(this.dir, `trace${suffix}.zip`) }));
      await guard(a.ctx.close());
      if (video) await guard(video.saveAs(path.join(this.dir, `video${suffix}.webm`)));
      fs.rmSync(path.join(this.dir, `.video-${a.name}`), { recursive: true, force: true });
    }
  }
}

type Fixtures = { flow: Flow };
export const test = base.extend<Fixtures>({
  flow: async ({ browser }, use, testInfo) => {
    // Every flow starts from the seeded state (Postgres re-seeded, dispatch keys flushed, bots restarted).
    if (process.env.EVIDENCE_NO_RESET !== '1') { sh('scripts/e2e/reset-state.sh'); await sleep(6000); }
    const flow = new Flow(testInfo.file.split('/').pop()!.replace(/\.spec\.ts$/, ''), browser);
    try {
      await use(flow);
    } finally {
      await flow.finish();
    }
  },
});

// ---- UI logins (same selectors as tests/e2e/browser/support.ts) ----
export async function loginUI(page: Page, role: 'customer' | 'driver' | 'admin' | 'merchant', email: string) {
  const cfg = {
    customer: { path: '/login', id: 'customer', btn: /^Login$/i },
    driver: { path: '/driver/login', id: 'driver', btn: /^Login$/i },
    admin: { path: '/admin/login', id: 'admin', btn: /Access System/i },
    merchant: { path: '/merchant/login', id: 'merchant', btn: /Login to Dashboard/i },
  }[role];
  await page.goto(`${WEB_URL}${cfg.path}`);
  await page.locator(`#${cfg.id}-email`).fill(email);
  await page.locator(`#${cfg.id}-password`).fill(PASSWORD);
  await page.getByRole('button', { name: cfg.btn }).click();
  await page.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 20_000 });
}

export async function apiLogin(email: string): Promise<string> {
  const res = await fetch(`${GATEWAY_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`login ${email}: ${res.status}`);
  const j = (await res.json()) as any;
  return j.data?.token || j.token;
}

export async function api(token: string | undefined, method: string, urlPath: string, body?: unknown) {
  const res = await fetch(`${GATEWAY_URL}/api/v1${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function until<T>(fn: () => Promise<T | null | undefined | false>, ms = 30_000, every = 500, label = 'condition'): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout waiting for ${label}`);
    await sleep(every);
  }
}

export const DANANG = { city: 'danang', a: { lat: 16.0544, lng: 108.2022 }, b: { lat: 16.0678, lng: 108.2208 } };
export const HUE = { city: 'hue', a: { lat: 16.4637, lng: 107.5909 }, b: { lat: 16.47, lng: 107.599 } };
export const ADMIN = 'admin@foodiego.com';
export const CUSTOMER = 'customer1@foodiego.com';
export const DRIVER1 = 'driver1@foodiego.com';
export const DRIVER2 = 'driver2@foodiego.com';
export const DRIVER3 = 'driver3@foodiego.com';
export const MERCHANT1 = 'merchant1@foodiego.com';
export const RESTAURANT_1 = '00000000-0000-4000-4444-000000000001';

export async function demo(adminTok: string, action: string, body: Record<string, unknown> = {}) {
  return api(adminTok, 'POST', `/admin/live/demo/${action}`, body);
}

/** Bots off, only driver1 online (offline for the others) so offers go to the driver the flow is filming. */
export async function onlyDriver(adminTok: string, who: string[]) {
  await demo(adminTok, 'bots', { city: 'danang', count: 0 });
  await demo(adminTok, 'bots', { city: 'hue', count: 0 });
  for (const e of [DRIVER1, DRIVER2, DRIVER3].filter((e) => !who.includes(e))) {
    await api(await apiLogin(e), 'POST', '/location/offline', {});
  }
  await sleep(1500);
}

export async function driverAt(token: string, p: { lat: number; lng: number }) {
  await api(token, 'POST', '/location/offline', {}); // resets the server-side speed baseline
  const on = await api(token, 'POST', '/location/online');
  if (!on.status || on.status >= 300) throw new Error(`online ${on.status} ${on.text}`);
  const r = await api(token, 'POST', '/location/ping', { lat: p.lat, lng: p.lng, recordedAtMs: Date.now() });
  if (r.status !== 202) throw new Error(`ping ${r.status} ${r.text}`);
}

export async function currentOffer(token: string): Promise<any | null> {
  const r = await api(token, 'GET', '/dispatch/offers/current');
  return r.json?.data ?? null;
}

export async function orderOf(token: string, id: string): Promise<any> {
  const r = await api(token, 'GET', `/orders/${id}`);
  return r.json?.data ?? r.json;
}

export async function waitOrderStatus(token: string, id: string, status: string, ms = 60_000) {
  return until(async () => ((await orderOf(token, id))?.status === status ? true : null), ms, 700, `order ${id.slice(0, 8)} -> ${status}`);
}

/** Checkout a cash food order via API as customer1 (UI is used for filming where the flow needs it). */
export async function cashFoodOrder(customerTok: string): Promise<string> {
  await api(customerTok, 'DELETE', '/cart');
  await api(customerTok, 'PUT', '/cart/items', { menu_item_id: '00000000-0000-4000-6666-000000000001', quantity: 1 });
  const cart = await api(customerTok, 'GET', '/cart');
  const res = await fetch(`${GATEWAY_URL}/api/v1/orders/checkout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${customerTok}`, 'Content-Type': 'application/json', 'Idempotency-Key': `ev-${crypto.randomUUID()}` },
    body: JSON.stringify({ cartVersion: cart.json?.data?.version ?? 1, addressId: '00000000-0000-4000-111a-000000000001', paymentMethod: 'CASH' }),
  });
  if (res.status !== 201) throw new Error(`checkout ${res.status} ${await res.text()}`);
  const j = (await res.json()) as any;
  return j.data?.orderId || j.orderId;
}

export async function merchantAccept(orderId: string) {
  const tok = await apiLogin(MERCHANT1);
  await until(async () => {
    const r = await api(tok, 'POST', `/orders/${orderId}/merchant-accept`, {});
    return r.status === 200 ? true : null;
  }, 20_000, 800, 'merchant-accept');
}

/** Straight-line GPS "drive" (<= ~50 m per 600 ms ping, far below the 120 km/h cut-off). Resolves when arrived. */
export async function drive(token: string, from: { lat: number; lng: number }, to: { lat: number; lng: number }, steps = 12, stepMs = 700) {
  for (let i = 1; i <= steps; i += 1) {
    const f = i / steps;
    await api(token, 'POST', '/location/ping', {
      lat: from.lat + (to.lat - from.lat) * f,
      lng: from.lng + (to.lng - from.lng) * f,
      recordedAtMs: Date.now(),
    });
    await sleep(stepMs);
  }
}

export async function bookRideApi(customerTok: string, a: { lat: number; lng: number }, b: { lat: number; lng: number }): Promise<string> {
  const q = await api(customerTok, 'POST', '/rides/quote', { pickup: a, dropoff: b });
  const quote = q.json?.data ?? q.json;
  const r = await api(customerTok, 'POST', '/rides', { pickup: a, dropoff: b, quoteId: quote?.quoteId, paymentMethod: 'cash' });
  if (r.status >= 300) throw new Error(`ride ${r.status} ${r.text}`);
  return r.json?.data?.orderId ?? r.json?.data?.id ?? r.json?.orderId;
}

export function sh(cmd: string): string {
  return execSync(cmd, { encoding: 'utf8', cwd: path.resolve(HERE, '../../..') });
}

export async function acceptOfferApi(token: string, orderId: string, ms = 30_000) {
  await until(async () => ((await currentOffer(token))?.orderId === orderId ? true : null), ms, 500, 'offer');
  const r = await api(token, 'POST', `/dispatch/offers/${orderId}/accept`);
  if (r.status >= 300) throw new Error(`accept ${r.status} ${r.text}`);
}

export async function snap(adminTok: string, city = 'danang'): Promise<any> {
  const r = await api(adminTok, 'GET', `/admin/live/snapshot?city=${city}`);
  return r.json?.data ?? r.json ?? {};
}
