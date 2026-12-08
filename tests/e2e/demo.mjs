// Live demo: 4 tiled Chrome windows (customer, merchant, driver, admin). Run: node tests/e2e/demo.mjs
// Env: PW_CHANNEL (chrome|msedge), PW_SLOWMO (ms), SCREEN=1920x1040, PAUSE (ms between steps)
import { execSync } from 'node:child_process';
import { registerHooks } from 'node:module';

// @playwright/test is installed in apps/web only.
const webPkg = new URL('../../apps/web/package.json', import.meta.url).href;
registerHooks({
  resolve: (spec, ctx, next) => next(spec, spec === '@playwright/test' ? { ...ctx, parentURL: webPkg } : ctx),
});
const { chromium } = await import('@playwright/test');
const {
  WEB_URL, loginCustomerUI, loginMerchantUI, loginDriverUI, loginAdminUI,
  customerPlaceOrderViaUI, sendChatMessageUI,
} = await import('./browser/support.ts');

const [W, H] = (process.env.SCREEN || '1920x1040').split('x').map((n) => Math.floor(n / 2));
const PAUSE = Number(process.env.PAUSE || 3000);
const browsers = [];

async function open(label, col, row) {
  const browser = await chromium.launch({
    headless: process.env.HEADLESS === '1',
    channel: process.env.PW_CHANNEL || 'chrome',
    slowMo: Number(process.env.PW_SLOWMO || 350),
    args: [`--window-position=${col * W},${row * H}`, `--window-size=${W},${H}`, '--force-device-scale-factor=0.7'],
  });
  browsers.push(browser);
  const page = await (await browser.newContext({ viewport: null })).newPage();
  page.label = label;
  page.on('load', () => paint(page));
  return page;
}

async function paint(page) {
  await page.evaluate((t) => {
    let el = document.getElementById('demo-caption');
    if (!el) {
      el = document.createElement('div');
      el.id = 'demo-caption';
      el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;padding:10px 16px;background:#111d;color:#fff;font:600 20px system-ui;pointer-events:none';
      document.body.append(el);
    }
    el.textContent = t;
  }, `${page.label}${page.note ? ': ' + page.note : ''}`).catch(() => {});
}

async function say(page, note) {
  page.note = note;
  console.log(`[${page.label}] ${note}`);
  await page.bringToFront();
  await paint(page);
  await page.waitForTimeout(PAUSE);
}

const see = (page, text) => page.getByText(text).first().waitFor({ state: 'visible', timeout: 20_000 });
const chat = (cmd) => execSync(`docker compose ${cmd} chat-review-service`, { cwd: new URL('../../', import.meta.url), stdio: 'ignore' });

async function main() {
  const [customer, merchant, driver, admin] = await Promise.all([
    open('KHÁCH', 0, 0), open('NHÀ HÀNG', 1, 0), open('TÀI XẾ', 0, 1), open('ADMIN', 1, 1),
  ]);
  await Promise.all([loginCustomerUI(customer), loginMerchantUI(merchant), loginDriverUI(driver), loginAdminUI(admin)]);

  await say(customer, 'chọn món và đặt đơn, trả bằng thẻ');
  const id = await customerPlaceOrderViaUI(customer, { paymentMethod: 'card' });
  const short = `Order #${id.slice(0, 8)}`;
  await say(customer, 'đơn đang CREATED, chờ nhà hàng, vẫn còn nút huỷ');

  await driver.goto(`${WEB_URL}/driver/available`);
  await driver.waitForTimeout(1500);
  if (await driver.getByText(short).count()) throw new Error('driver sees the order before acceptance');
  await say(driver, 'chưa thấy đơn này vì nhà hàng chưa nhận');

  await sendChatMessageUI(customer, 'Cho mình ít cay nhé');
  await merchant.goto(`${WEB_URL}/merchant/orders/${id}`);
  await see(merchant, 'Cho mình ít cay nhé');
  await say(merchant, 'thấy đơn mới và tin nhắn của khách, bấm nhận đơn');
  await merchant.getByTestId('merchant-accept').click();
  await see(merchant, /SEARCHING_DRIVER|Searching Driver/i);
  await sendChatMessageUI(merchant, 'Quán nhận rồi, ít cay nha');

  await customer.reload();
  await see(customer, /SEARCHING_DRIVER|Searching Driver/i);
  if (await customer.getByRole('button', { name: /Cancel Order/i }).count()) throw new Error('cancel still visible');
  await say(customer, 'nhà hàng đã nhận, đang tìm tài xế, nút huỷ biến mất');

  await driver.reload();
  await see(driver, short);
  await say(driver, 'giờ mới thấy đơn, bấm nhận');
  await driver.locator('div').filter({ hasText: short })
    .filter({ has: driver.getByRole('button', { name: /Accept Order/i }) }).last()
    .getByRole('button', { name: /Accept Order/i }).click();
  await driver.waitForURL('**/driver/active');
  await driver.goto(`${WEB_URL}/driver/orders/${id}`);
  await see(driver, /ASSIGNED|Assigned/);
  await sendChatMessageUI(driver, 'Em đang tới quán');
  await say(driver, 'lấy món');
  await driver.getByRole('button', { name: /PICKED[_\s]UP|Pick Up/i }).first().click();
  await driver.getByRole('button', { name: /DELIVERED|Mark Delivered/i }).first().waitFor();

  await admin.goto(`${WEB_URL}/admin/orders/${id}`);
  await see(admin, 'Em đang tới quán');
  await say(admin, 'theo dõi đơn PICKED_UP và đọc được đoạn chat');

  await say(driver, 'giao xong');
  await driver.getByRole('button', { name: /DELIVERED|Mark Delivered/i }).first().click();
  await customer.waitForTimeout(1500);
  await customer.reload();
  await customer.getByRole('button', { name: /Write a Review/i }).click();
  const form = customer.locator('form').filter({ has: customer.locator('#comment') });
  await form.locator('button[type="button"]').nth(4).click();
  await customer.locator('#comment').fill('Cơm ngon, giao nhanh');
  await say(customer, 'đơn DELIVERED, chấm 5 sao');
  await customer.getByRole('button', { name: /Submit Review/i }).click();
  await see(customer, 'Cơm ngon, giao nhanh');

  await say(admin, 'tắt chat-review-service để thử sự cố');
  chat('stop');
  try {
    const id2 = await customerPlaceOrderViaUI(customer, { paymentMethod: 'card' });
    await say(customer, 'chat đang tắt nhưng vẫn đặt được đơn');
    await merchant.goto(`${WEB_URL}/merchant/orders/${id2}`);
    await merchant.getByTestId('merchant-accept').click();
    await see(merchant, /SEARCHING_DRIVER|Searching Driver/i);
    await say(merchant, 'chat tắt, nhà hàng vẫn nhận đơn bình thường');
  } finally {
    chat('start');
  }
  await say(admin, 'đã bật lại chat. Hết demo, bạn có thể tự bấm thử');
  console.log('DEMO OK');
}

try {
  await main();
} catch (err) {
  console.error('DEMO FAILED', err);
  process.exitCode = 1;
}
if (process.env.HEADLESS === '1') await Promise.all(browsers.map((b) => b.close()));
// Headed: windows stay open until the viewer closes them.
else await Promise.all(browsers.map((b) => new Promise((r) => (b.isConnected() ? b.on('disconnected', r) : r()))));
