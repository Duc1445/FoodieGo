import * as pw from '@playwright/test';

const { test, expect } = (pw as unknown as { default?: typeof pw }).default ?? pw;
import {
  WEB_URL,
  SEEDED,
  apiCreateOrder,
  apiLogin,
  loginCustomerUI,
} from './support.ts';

test.describe('F10 Boundary & Guard Tests on :8080', () => {
  test('T2-F10-1: Customer visiting /merchant, /driver, or /admin is redirected to /unauthorized or role login', async ({
    page,
  }) => {
    await loginCustomerUI(page);

    for (const protectedPath of ['/merchant', '/driver', '/admin']) {
      await page.goto(`${WEB_URL}${protectedPath}`);
      await page.waitForTimeout(300);
      const currentPath = new URL(page.url()).pathname;
      expect(
        currentPath === '/unauthorized' ||
          currentPath.endsWith('/login') ||
          currentPath === '/',
        `Expected guard redirect for ${protectedPath}, got ${currentPath}`
      ).toBe(true);
    }
  });

  test('T2-F10-2: Unauthenticated user visiting /checkout or /orders/:id is redirected to /login', async ({
    page,
  }) => {
    await page.goto(`${WEB_URL}/login`);
    await page.evaluate(() => localStorage.clear());

    await page.goto(`${WEB_URL}/checkout`);
    await page.waitForURL((u) => u.pathname.endsWith('/login'), { timeout: 10_000 });

    await page.goto(`${WEB_URL}/orders/00000000-0000-4000-9999-000000000001`);
    await page.waitForURL((u) => u.pathname.endsWith('/login'), { timeout: 10_000 });
  });

  test('T2-F10-3: Wrong password on :8080/login displays error without storing auth token', async ({
    page,
  }) => {
    await page.goto(`${WEB_URL}/login`);
    await page.evaluate(() => localStorage.clear());
    await page.locator('#customer-email').fill(SEEDED.CUSTOMER_1_EMAIL);
    await page.locator('#customer-password').fill('wrong-password-999');
    await page.getByRole('button', { name: /^Login$/i }).click();

    await page.waitForTimeout(800);
    expect(new URL(page.url()).pathname).toBe('/login');
    const stored = await page.evaluate(() => localStorage.getItem('foodiego-auth'));
    if (stored) {
      const parsed = JSON.parse(stored) as { state?: { tokens?: { customer?: string } } };
      expect(parsed.state?.tokens?.customer || null).toBeNull();
    }
  });

  test('T2-F10-4: Active order detail page renders canonical 7-state badges without legacy state strings', async ({
    page,
  }) => {
    const token = await apiLogin(SEEDED.CUSTOMER_1_EMAIL);
    const orderId = await apiCreateOrder(token, 'CARD');

    await loginCustomerUI(page);
    await page.goto(`${WEB_URL}/orders/${orderId}`);
    await expect(page.getByText(/CREATED|SEARCHING_DRIVER/i).first()).toBeVisible({ timeout: 15_000 });

    const bodyText = await page.locator('body').innerText();
    for (const legacy of ['MERCHANT_ACCEPTED', 'READY_FOR_PICKUP', 'RESERVED', 'COMPLETED']) {
      expect(bodyText).not.toContain(legacy);
    }
  });

  test('T2-F10-5: Page reload on /orders/:id preserves customer auth session and 7-state timeline', async ({
    page,
  }) => {
    const token = await apiLogin(SEEDED.CUSTOMER_1_EMAIL);
    const orderId = await apiCreateOrder(token, 'CARD');

    await loginCustomerUI(page);
    await page.goto(`${WEB_URL}/orders/${orderId}`);
    await expect(page.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible({ timeout: 15_000 });

    await page.reload();
    expect(new URL(page.url()).pathname).toBe(`/orders/${orderId}`);
    await expect(page.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Order Tracking|Order Timeline/i).first()).toBeVisible({ timeout: 10_000 });
  });
});
