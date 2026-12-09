import * as pw from '@playwright/test';

const { defineConfig } = (pw as unknown as { default?: typeof pw }).default ?? pw;

const WEB_URL = process.env.WEB_URL || process.env.WEB_BASE_URL || 'http://localhost:8080';

export default defineConfig({
  testDir: './browser',
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        channel: process.env.PW_CHANNEL, // e.g. chrome / msedge when bundled Chromium is missing
        launchOptions: {
          slowMo: Number(process.env.PW_SLOWMO || 0),
          ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM, args: ['--no-sandbox'] } : {}),
        },
      },
    },
  ],
});
