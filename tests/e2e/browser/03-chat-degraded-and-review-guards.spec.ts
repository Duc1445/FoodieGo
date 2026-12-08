import * as pw from '@playwright/test';

const { test, expect } = (pw as unknown as { default?: typeof pw }).default ?? pw;
import {
  WEB_URL,
  GATEWAY_URL,
  SEEDED,
  apiCreateOrder,
  apiLogin,
  locateChatInput,
  locateChatSendButton,
  loginAdminUI,
  loginCustomerUI,
  loginDriverUI,
  loginMerchantUI,
} from './support.ts';

async function apiDeliverOrder(orderId: string): Promise<void> {
  const driverToken = await apiLogin(SEEDED.DRIVER_1_EMAIL);
  const merchantToken = await apiLogin(SEEDED.MERCHANT_1_EMAIL);
  // The delivery exists only after payment and the restaurant's acceptance.
  let deliveryId: string | undefined;
  for (let i = 0; i < 30 && !deliveryId; i += 1) {
    await fetch(`${GATEWAY_URL}/api/v1/orders/${orderId}/merchant-accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${merchantToken}` },
    });
    const delRes = await fetch(`${GATEWAY_URL}/api/v1/delivery/order/${orderId}`, {
      headers: { Authorization: `Bearer ${driverToken}` },
    });
    deliveryId = ((await delRes.json()) as { data?: { id?: string } }).data?.id;
    if (!deliveryId) await new Promise((r) => setTimeout(r, 500));
  }
  if (!deliveryId) {
    throw new Error(`No delivery found for order ${orderId}`);
  }
  await fetch(`${GATEWAY_URL}/api/v1/delivery/${deliveryId}/accept`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${driverToken}` },
  });
  await fetch(`${GATEWAY_URL}/api/v1/delivery/${deliveryId}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${driverToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'picked_up' }),
  });
  await fetch(`${GATEWAY_URL}/api/v1/delivery/${deliveryId}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${driverToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'delivered' }),
  });
}

test.describe('F11, T3-P12 & T4-W07: Review Guards, Empty Chat Guard & Graceful Degraded Chat UI', () => {
  test('T2-F11-1: Review form is hidden while order is pre-DELIVERED', async ({ page }) => {
    const token = await apiLogin(SEEDED.CUSTOMER_1_EMAIL);
    const orderId = await apiCreateOrder(token, 'CARD');

    await loginCustomerUI(page);
    await page.goto(`${WEB_URL}/orders/${orderId}`);
    await expect(page.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /Write a Review|Submit Review/i })).toHaveCount(0);
    await expect(page.locator('#comment')).toHaveCount(0);
  });

  test('T2-F11-2: After submitting review once on DELIVERED order, reload hides duplicate review form', async ({
    page,
  }) => {
    const token = await apiLogin(SEEDED.CUSTOMER_1_EMAIL);
    const orderId = await apiCreateOrder(token, 'CARD');
    await new Promise((r) => setTimeout(r, 1200));
    await apiDeliverOrder(orderId);

    await loginCustomerUI(page);
    await page.goto(`${WEB_URL}/orders/${orderId}`);
    await expect(page.getByText(/DELIVERED|Delivered/i).first()).toBeVisible({ timeout: 15_000 });

    const writeBtn = page.getByRole('button', { name: /Write a Review/i });
    if ((await writeBtn.count()) > 0) await writeBtn.click();

    const ratingForm = page.locator('form').filter({ has: page.locator('#comment') });
    await ratingForm.locator('button[type="button"]').nth(4).click();
    const comment = `Single review reload check ${Date.now()}`;
    await page.locator('#comment').fill(comment);
    await page.getByRole('button', { name: /Submit Review/i }).click();
    await expect(page.getByText(comment).first()).toBeVisible({ timeout: 15_000 });

    await page.reload();
    await expect(page.getByText(comment).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /Submit Review/i })).toHaveCount(0);
  });

  test('T2-F11-3: Empty/whitespace chat message send button is disabled or blocked without crash', async ({
    page,
  }) => {
    const token = await apiLogin(SEEDED.CUSTOMER_1_EMAIL);
    const orderId = await apiCreateOrder(token, 'CARD');

    await loginCustomerUI(page);
    await page.goto(`${WEB_URL}/orders/${orderId}`);
    const input = locateChatInput(page);
    await expect(input).toBeVisible({ timeout: 15_000 });

    let postCount = 0;
    page.on('request', (req) => {
      if (req.url().includes(`/api/v1/chat/${orderId}/messages`) && req.method() === 'POST') {
        postCount += 1;
      }
    });

    await input.fill('   ');
    const sendBtn = locateChatSendButton(page);
    if (await sendBtn.isEnabled()) {
      await sendBtn.click();
      await page.waitForTimeout(300);
    }
    expect(postCount).toBe(0);
  });

  test('T2-F11-4, T3-P12 & T4-W07: On 503 CHAT_DEGRADED, order detail renders items/timeline + non-blocking degraded notice', async ({
    page,
  }) => {
    const token = await apiLogin(SEEDED.CUSTOMER_1_EMAIL);
    const orderId = await apiCreateOrder(token, 'CARD');

    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await loginCustomerUI(page);

    await page.route('**/api/v1/chat/**', async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'CHAT_DEGRADED', error: 'Chat service temporarily unavailable' }),
      });
    });

    await page.goto(`${WEB_URL}/orders/${orderId}`);
    await expect(page.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Order Items/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Order Tracking|Order Timeline/i).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/degraded|unavailable|temporarily|tạm thời/i).first()).toBeVisible({
      timeout: 10_000,
    });
    expect(pageErrors).toHaveLength(0);
  });

  test('T2-F11-5: Merchant, Driver, and Admin order detail pages do NOT render customer review submission form', async ({
    browser,
  }) => {
    const token = await apiLogin(SEEDED.CUSTOMER_1_EMAIL);
    const orderId = await apiCreateOrder(token, 'CARD');
    await new Promise((r) => setTimeout(r, 1200));
    await apiDeliverOrder(orderId);

    const [mCtx, dCtx, aCtx] = await Promise.all([
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
    ]);
    const [mPage, dPage, aPage] = await Promise.all([
      mCtx.newPage(),
      dCtx.newPage(),
      aCtx.newPage(),
    ]);

    try {
      await loginMerchantUI(mPage);
      await mPage.goto(`${WEB_URL}/merchant/orders/${orderId}`);
      await expect(mPage.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible({ timeout: 15_000 });
      await expect(mPage.getByRole('button', { name: /Write a Review|Submit Review/i })).toHaveCount(0);

      await loginDriverUI(dPage);
      await dPage.goto(`${WEB_URL}/driver/orders/${orderId}`);
      await expect(dPage.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible({ timeout: 15_000 });
      await expect(dPage.getByRole('button', { name: /Write a Review|Submit Review/i })).toHaveCount(0);

      await loginAdminUI(aPage);
      await aPage.goto(`${WEB_URL}/admin/orders/${orderId}`);
      await expect(aPage.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible({ timeout: 15_000 });
      await expect(aPage.getByRole('button', { name: /Write a Review|Submit Review/i })).toHaveCount(0);
    } finally {
      await Promise.all([mCtx.close(), dCtx.close(), aCtx.close()]);
    }
  });
});
