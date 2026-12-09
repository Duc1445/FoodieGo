import * as pw from '@playwright/test';
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';

const { expect } = (pw as unknown as { default?: typeof pw }).default ?? pw;

export const WEB_URL = (process.env.WEB_URL || process.env.WEB_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '');
export const GATEWAY_URL = (process.env.GATEWAY_URL || 'http://localhost:3000').replace(/\/+$/, '');
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD || '123456';

export const SEEDED = {
  RESTAURANT_1: '00000000-0000-4000-4444-000000000001',
  MENU_ITEM_1: '00000000-0000-4000-6666-000000000001',
  CUSTOMER_1_EMAIL: 'customer1@foodiego.com',
  MERCHANT_1_EMAIL: 'merchant1@foodiego.com',
  DRIVER_1_EMAIL: 'driver1@foodiego.com',
  ADMIN_EMAIL: 'admin@foodiego.com',
};

export async function loginCustomerUI(page: Page, email = SEEDED.CUSTOMER_1_EMAIL, password = DEMO_PASSWORD): Promise<void> {
  await page.goto(`${WEB_URL}/login`);
  await page.locator('#customer-email').fill(email);
  await page.locator('#customer-password').fill(password);
  await page.getByRole('button', { name: /^Login$/i }).click();
  await page.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 15_000 });
}

export async function loginMerchantUI(page: Page, email = SEEDED.MERCHANT_1_EMAIL, password = DEMO_PASSWORD): Promise<void> {
  await page.goto(`${WEB_URL}/merchant/login`);
  await page.locator('#merchant-email').fill(email);
  await page.locator('#merchant-password').fill(password);
  await page.getByRole('button', { name: /Login to Dashboard/i }).click();
  await page.waitForURL((u) => !u.pathname.endsWith('/merchant/login'), { timeout: 15_000 });
}

export async function loginDriverUI(page: Page, email = SEEDED.DRIVER_1_EMAIL, password = DEMO_PASSWORD): Promise<void> {
  await page.goto(`${WEB_URL}/driver/login`);
  await page.locator('#driver-email').fill(email);
  await page.locator('#driver-password').fill(password);
  await page.getByRole('button', { name: /^Login$/i }).click();
  await page.waitForURL((u) => !u.pathname.endsWith('/driver/login'), { timeout: 15_000 });
}

export async function loginAdminUI(page: Page, email = SEEDED.ADMIN_EMAIL, password = DEMO_PASSWORD): Promise<void> {
  await page.goto(`${WEB_URL}/admin/login`);
  await page.locator('#admin-email').fill(email);
  await page.locator('#admin-password').fill(password);
  await page.getByRole('button', { name: /Access System/i }).click();
  await page.waitForURL((u) => !u.pathname.endsWith('/admin/login'), { timeout: 15_000 });
}

export async function createFourRoleContexts(browser: Browser): Promise<{
  customerCtx: BrowserContext;
  merchantCtx: BrowserContext;
  driverCtx: BrowserContext;
  adminCtx: BrowserContext;
  customerPage: Page;
  merchantPage: Page;
  driverPage: Page;
  adminPage: Page;
}> {
  const [customerCtx, merchantCtx, driverCtx, adminCtx] = await Promise.all([
    browser.newContext(),
    browser.newContext(),
    browser.newContext(),
    browser.newContext(),
  ]);
  const [customerPage, merchantPage, driverPage, adminPage] = await Promise.all([
    customerCtx.newPage(),
    merchantCtx.newPage(),
    driverCtx.newPage(),
    adminCtx.newPage(),
  ]);
  return {
    customerCtx,
    merchantCtx,
    driverCtx,
    adminCtx,
    customerPage,
    merchantPage,
    driverPage,
    adminPage,
  };
}

export async function customerPlaceOrderViaUI(
  page: Page,
  { paymentMethod = 'card' }: { paymentMethod?: 'cash' | 'card' | 'wallet' } = {}
): Promise<string> {
  await page.goto(`${WEB_URL}/`);
  await page.locator(`a[href="/restaurant/${SEEDED.RESTAURANT_1}"]`).first().click();
  await page.waitForURL(`**/restaurant/${SEEDED.RESTAURANT_1}`);

  await page.locator('a[href^="/food/"]').first().waitFor({ state: 'visible', timeout: 15_000 });
  await page.locator('a[href^="/food/"]').first().click();

  const [cartRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/cart/items') && !['GET', 'OPTIONS'].includes(r.request().method())),
    page.getByRole('button', { name: /Add to Cart/i }).click(),
  ]);
  expect(cartRes.ok(), `add to cart: ${cartRes.status()}`).toBe(true);

  await page.goto(`${WEB_URL}/cart`);
  await page.getByRole('button', { name: /Checkout/i }).first().click();
  await page.waitForURL('**/checkout', { timeout: 15_000 });

  // Saved address loads asynchronously; submitting before it is selected is a validation error.
  await expect(page.getByRole('radio', { name: /Default/ })).toBeChecked({ timeout: 15_000 });
  await page.locator(`input[name="payment"][value="${paymentMethod}"]`).check();

  const placeOrderBtn = page.getByRole('button', { name: /Place Order/i });
  await expect(placeOrderBtn).toBeEnabled({ timeout: 15_000 });

  const [checkoutRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        (res.url().includes('/api/v1/orders/checkout') || res.url().endsWith('/api/v1/orders')) &&
        res.request().method() === 'POST',
      { timeout: 20_000 }
    ),
    placeOrderBtn.click(),
  ]);

  expect(checkoutRes.status()).toBe(201);
  const body = (await checkoutRes.json()) as {
    data?: { orderId?: string; id?: string };
    order?: { orderId?: string; id?: string };
    orderId?: string;
  };
  const orderId = body.data?.orderId || body.data?.id || body.order?.orderId || body.order?.id || body.orderId;
  if (!orderId) {
    throw new Error(`Checkout response missing orderId: ${JSON.stringify(body)}`);
  }

  // Never rely on OrderSuccessPage; navigate directly to /orders/:id
  await page.goto(`${WEB_URL}/orders/${orderId}`);
  await expect(page.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible({ timeout: 15_000 });
  return orderId;
}

export function locateChatContainer(page: Page): Locator {
  return page
    .locator('[data-testid="order-chat"], [data-testid="order-chat-panel"]')
    .or(page.locator('section, div').filter({ hasText: /Order Chat|Chat/i }).filter({ has: page.locator('input, textarea') }))
    .first();
}

export function locateChatInput(page: Page): Locator {
  return page
    .locator('[data-testid="chat-input"]')
    .or(page.getByPlaceholder(/message|chat|type a message|nhắn/i))
    .first();
}

export function locateChatSendButton(page: Page): Locator {
  return page
    .locator('[data-testid="chat-send"], [data-testid="send-chat-button"]')
    .or(page.getByRole('button', { name: /^(Send|Gửi|Send Message)$/i }))
    .first();
}

export async function sendChatMessageUI(page: Page, text: string): Promise<void> {
  const input = locateChatInput(page);
  await expect(input).toBeVisible({ timeout: 15_000 });
  await input.fill(text);
  const sendBtn = locateChatSendButton(page);
  await expect(sendBtn).toBeEnabled({ timeout: 5_000 });
  await sendBtn.click();
  await expect(page.getByText(text).first()).toBeVisible({ timeout: 10_000 });
}

export async function apiLogin(email: string, password = DEMO_PASSWORD): Promise<string> {
  const res = await fetch(`${GATEWAY_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`API login failed for ${email}: ${res.status}`);
  }
  const json = (await res.json()) as { data?: { token?: string }; token?: string };
  const token = json.data?.token || json.token;
  if (!token) throw new Error(`Missing token for ${email}`);
  return token;
}

export async function apiCreateOrder(customerToken: string, paymentMethod = 'CARD'): Promise<string> {
  await fetch(`${GATEWAY_URL}/api/v1/cart`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  await fetch(`${GATEWAY_URL}/api/v1/cart/items`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${customerToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ menu_item_id: SEEDED.MENU_ITEM_1, quantity: 1 }),
  });
  const cartRes = await fetch(`${GATEWAY_URL}/api/v1/cart`, {
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  const cartJson = (await cartRes.json()) as { data?: { version?: number } };
  const cartVersion = cartJson.data?.version ?? 1;

  const res = await fetch(`${GATEWAY_URL}/api/v1/orders/checkout`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${customerToken}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `pw-${crypto.randomUUID()}`,
    },
    body: JSON.stringify({
      cartVersion,
      addressId: '00000000-0000-4000-111a-000000000001',
      paymentMethod,
    }),
  });
  if (res.status !== 201) {
    throw new Error(`API checkout failed: ${res.status} ${await res.text()}`);
  }
  const body = (await res.json()) as { data?: { orderId?: string }; orderId?: string };
  const orderId = body.data?.orderId || body.orderId;
  if (!orderId) throw new Error('Missing orderId from API checkout');
  return orderId;
}

async function postJson(token: string, urlPath: string, body: unknown = {}): Promise<Response> {
  return fetch(`${GATEWAY_URL}${urlPath}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Pickup point of an order, read as admin. */
export async function apiOrderPickup(orderId: string): Promise<{ lat: number; lng: number }> {
  const admin = await apiLogin(SEEDED.ADMIN_EMAIL);
  const res = await fetch(`${GATEWAY_URL}/api/v1/orders/${orderId}`, { headers: { Authorization: `Bearer ${admin}` } });
  const json = (await res.json()) as { data?: { pickup?: { lat: number; lng: number } } };
  const pickup = json.data?.pickup;
  if (!pickup) throw new Error(`Order ${orderId} has no pickup: ${JSON.stringify(json)}`);
  return pickup;
}

/** Driver goes online and pings once at the point (the location API is the only way to be seen by dispatch). */
export async function apiDriverOnlineAt(driverToken: string, lat: number, lng: number): Promise<void> {
  // offline -> online resets the server's speed baseline (a driver reappearing across town is not a GPS teleport)
  await postJson(driverToken, '/api/v1/location/offline');
  const on = await postJson(driverToken, '/api/v1/location/online');
  if (!on.ok) throw new Error(`location/online: ${on.status}`);
  const p = await postJson(driverToken, '/api/v1/location/ping', { lat, lng, recordedAtMs: Date.now() });
  if (p.status !== 202) throw new Error(`location/ping: ${p.status}`);
}

/** Driver at the pickup -> wait for the offer -> accept (API flavour of the offer modal). */
export async function apiDriverTakesOrder(driverToken: string, orderId: string): Promise<void> {
  const pickup = await apiOrderPickup(orderId);
  await apiDriverOnlineAt(driverToken, pickup.lat, pickup.lng);
  for (let i = 0; i < 50; i += 1) {
    const r = await fetch(`${GATEWAY_URL}/api/v1/dispatch/offers/current`, { headers: { Authorization: `Bearer ${driverToken}` } });
    const offer = ((await r.json()) as { data?: { orderId?: string } | null }).data;
    if (offer?.orderId === orderId) {
      const acc = await postJson(driverToken, `/api/v1/dispatch/offers/${orderId}/accept`);
      if (!acc.ok) throw new Error(`offer accept: ${acc.status}`);
      return;
    }
    await new Promise((r2) => setTimeout(r2, 500));
  }
  throw new Error(`No offer for order ${orderId}`);
}

export async function apiDriverStatus(driverToken: string, orderId: string, status: 'PICKED_UP' | 'DELIVERED'): Promise<void> {
  const res = await postJson(driverToken, `/api/v1/orders/${orderId}/driver-status`, { status });
  if (!res.ok) throw new Error(`driver-status ${status}: ${res.status}`);
}
