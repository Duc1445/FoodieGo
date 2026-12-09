import * as pw from '@playwright/test';

const { test, expect } = (pw as unknown as { default?: typeof pw }).default ?? pw;
import {
  WEB_URL,
  SEEDED,
  apiDriverOnlineAt,
  apiLogin,
  apiOrderPickup,
  createFourRoleContexts,
  customerPlaceOrderViaUI,
  loginAdminUI,
  loginCustomerUI,
  loginDriverUI,
  loginMerchantUI,
  sendChatMessageUI,
} from './support.ts';

test.describe('T4-W01 & T3-P11: 4-Role Order Lifecycle, 7-State UI, Chat & Review on :8080', () => {
  test('T4-W01 & T3-P11: Full 4-Role Browser Lifecycle (Customer -> Driver -> Merchant -> Admin -> Chat -> DELIVERED -> Review)', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const {
      customerCtx,
      merchantCtx,
      driverCtx,
      adminCtx,
      customerPage,
      merchantPage,
      driverPage,
      adminPage,
    } = await createFourRoleContexts(browser);

    try {
      // T1-F10-1: Customer logs in on :8080, browses Restaurant 1, adds to cart, checks out
      await loginCustomerUI(customerPage);
      const orderId = await customerPlaceOrderViaUI(customerPage, { paymentMethod: 'card' });

      // Saga settles but the order STAYS CREATED until the restaurant accepts
      await expect(customerPage.getByText(/CREATED|Created/).first()).toBeVisible({ timeout: 20_000 });
      await expect(customerPage.getByText(/SEARCHING_DRIVER|Searching Driver/i)).toHaveCount(0);
      await expect(customerPage.getByRole('button', { name: /Cancel Order/i }).first()).toBeVisible({
        timeout: 10_000,
      });
      await expect(customerPage.getByText(/MERCHANT_ACCEPTED|READY_FOR_PICKUP|RESERVED/i)).toHaveCount(0);

      // T1-F11-1: Customer sends Order Chat message on /orders/:id
      const custMsg = `Customer note ${Date.now()}`;
      await sendChatMessageUI(customerPage, custMsg);

      // T1-F10-2: Merchant logs in on :8080/merchant/login and opens /merchant/orders/:id
      await loginMerchantUI(merchantPage);
      await merchantPage.goto(`${WEB_URL}/merchant/orders/${orderId}`);
      await expect(merchantPage.getByText(`Order #${orderId.slice(0, 8)}`)).toBeVisible({ timeout: 15_000 });
      await expect(merchantPage.getByText(/CREATED|Created/).first()).toBeVisible({ timeout: 15_000 });

      // Driver must not see the order before the restaurant accepts
      await loginDriverUI(driverPage);
      await driverPage.goto(`${WEB_URL}/driver`);
      await expect(driverPage.getByRole('button', { name: /^Nhận$/ })).toHaveCount(0);

      // Merchant accepts (data-testid merchant-accept) -> SEARCHING_DRIVER
      const acceptBtn = merchantPage.getByTestId('merchant-accept');
      await expect(acceptBtn).toBeVisible({ timeout: 15_000 });
      await acceptBtn.click();
      await expect(merchantPage.getByText(/SEARCHING_DRIVER|Searching Driver/i).first()).toBeVisible({
        timeout: 15_000,
      });

      // Customer can no longer cancel once accepted
      await customerPage.reload();
      await expect(customerPage.getByText(/SEARCHING_DRIVER|Searching Driver/i).first()).toBeVisible({
        timeout: 15_000,
      });
      await expect(customerPage.getByRole('button', { name: /Cancel Order/i })).toHaveCount(0);

      // T1-F11-2: Merchant sees customer chat and replies
      await expect(merchantPage.getByText(custMsg).first()).toBeVisible({ timeout: 15_000 });
      const merchMsg = `Merchant packing ${Date.now()}`;
      await sendChatMessageUI(merchantPage, merchMsg);

      // T1-F10-3: Driver logs in on :8080/driver/login, accepts order, picks up, and chats
      const orderShort = `Order #${orderId.slice(0, 8)}`;
      // Dispatch offers the order to the driver standing at the pickup point; the driver accepts in the modal.
      const driverToken = await apiLogin(SEEDED.DRIVER_1_EMAIL);
      const pickup = await apiOrderPickup(orderId);
      await apiDriverOnlineAt(driverToken, pickup.lat, pickup.lng);
      await driverPage.goto(`${WEB_URL}/driver`);
      const takeBtn = driverPage.getByRole('button', { name: /^Nhận$/ });
      await expect(takeBtn).toBeVisible({ timeout: 30_000 });
      await takeBtn.click();
      await driverPage.waitForURL('**/driver/active', { timeout: 15_000 });

      // Open driver order detail page /driver/orders/:id
      await driverPage.goto(`${WEB_URL}/driver/orders/${orderId}`);
      await expect(driverPage.getByText(/ASSIGNED|Assigned/i).first()).toBeVisible({ timeout: 15_000 });

      // T1-F11-3: Driver sees conversation and replies
      await expect(driverPage.getByText(custMsg).first()).toBeVisible({ timeout: 15_000 });
      await expect(driverPage.getByText(merchMsg).first()).toBeVisible({ timeout: 15_000 });
      const drvMsg = `Driver on the way ${Date.now()}`;
      await sendChatMessageUI(driverPage, drvMsg);

      // Driver transitions ASSIGNED -> PICKED_UP
      const pickupBtn = driverPage
        .getByRole('button', { name: /PICKED[_\s]UP|Pick Up/i })
        .first();
      await pickupBtn.click();
      await expect(driverPage.getByText(/PICKED_UP|Picked Up/i).first()).toBeVisible({ timeout: 15_000 });

      // T1-F10-4: Admin logs in on :8080/admin/login and inspects /admin/orders/:id
      await loginAdminUI(adminPage);
      await adminPage.goto(`${WEB_URL}/admin/orders/${orderId}`);
      await expect(adminPage.getByText(orderShort)).toBeVisible({ timeout: 15_000 });
      await expect(adminPage.getByText(/PICKED_UP|Picked Up/i).first()).toBeVisible({ timeout: 15_000 });

      // T1-F11-4: Admin views/moderates Order Chat
      await expect(adminPage.getByText(drvMsg).first()).toBeVisible({ timeout: 15_000 });
      const adminMsg = `Admin support check ${Date.now()}`;
      await sendChatMessageUI(adminPage, adminMsg);

      // Driver transitions PICKED_UP -> DELIVERED
      const deliverBtn = driverPage
        .getByRole('button', { name: /DELIVERED|Mark Delivered/i })
        .first();
      await deliverBtn.click();
      await expect(driverPage.getByText(/DELIVERED|Delivered/i).first()).toBeVisible({ timeout: 15_000 });

      // T1-F11-5: Customer refreshes /orders/:id, confirms DELIVERED, submits review, verifies on /restaurant/:id
      await customerPage.reload();
      await expect(customerPage.getByText(/DELIVERED|Delivered/i).first()).toBeVisible({ timeout: 15_000 });

      const writeReviewBtn = customerPage.getByRole('button', { name: /Write a Review/i });
      if ((await writeReviewBtn.count()) > 0) {
        await writeReviewBtn.click();
      }

      const stars = customerPage.locator('button').filter({ has: customerPage.locator('svg') });
      const starByAria = customerPage.getByRole('button', { name: /5 star|star 5|Rate 5/i }).first();
      if ((await starByAria.count()) > 0) {
        await starByAria.click();
      } else {
        // StarRating renders 5 interactive star buttons before Submit Review
        const ratingForm = customerPage.locator('form').filter({ has: customerPage.locator('#comment') });
        await ratingForm.locator('button[type="button"]').nth(4).click();
      }
      expect(await stars.count()).toBeGreaterThan(0);

      const reviewText = `Playwright 4-role review ${Date.now()}`;
      await customerPage.locator('#comment').fill(reviewText);
      await customerPage.getByRole('button', { name: /Submit Review/i }).click();
      await expect(customerPage.getByText(reviewText).first()).toBeVisible({ timeout: 15_000 });

      // Verify review appears on RestaurantDetailPage
      await customerPage.goto(`${WEB_URL}/restaurant/${SEEDED.RESTAURANT_1}`);
      await expect(customerPage.getByText(reviewText).first()).toBeVisible({ timeout: 15_000 });
    } finally {
      await Promise.all([
        customerCtx.close(),
        merchantCtx.close(),
        driverCtx.close(),
        adminCtx.close(),
      ]);
    }
  });

  test('T1-F10-5: Customer cancels ready CREATED (not yet accepted) order in UI and sees CANCELLED badge', async ({
    page,
  }) => {
    await loginCustomerUI(page);
    const orderId = await customerPlaceOrderViaUI(page, { paymentMethod: 'card' });
    await expect(page.getByText(/CREATED|Created/).first()).toBeVisible({ timeout: 20_000 });

    const cancelBtn = page.getByRole('button', { name: /Cancel Order/i }).first();
    await expect(cancelBtn).toBeVisible({ timeout: 10_000 });
    await cancelBtn.click();

    const confirmBtn = page.getByRole('button', { name: /Confirm|Yes, Cancel/i }).first();
    if ((await confirmBtn.count()) > 0) {
      await confirmBtn.click();
    }

    await expect(page.getByText(/CANCELLED|Cancelled/i).first()).toBeVisible({ timeout: 15_000 });
    expect(orderId).toBeTruthy();
  });
});
