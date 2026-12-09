import * as pw from '@playwright/test';

const { defineConfig } = (pw as unknown as { default?: typeof pw }).default ?? pw;

const WEB_URL = process.env.WEB_URL || 'http://localhost';
const OUT = process.env.EVIDENCE_DIR || '../../docs/e2e-evidence/2026-12-09';

// Evidence run: one spec per flow, every flow records video + trace + named full-page screenshots.
export default defineConfig({
  testDir: './evidence',
  outputDir: `${OUT}/_raw`,
  timeout: 600_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: `${OUT}/results.json` }], ['html', { outputFolder: `${OUT}/playwright-report`, open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    // Video, trace and named screenshots are recorded explicitly per actor by evidence/lib.ts (every flow
    // has several browser contexts); the built-in recorders would start a second, conflicting trace/video.
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    viewport: { width: 1366, height: 800 },
    actionTimeout: 15_000,
    navigationTimeout: 25_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        channel: process.env.PW_CHANNEL || undefined,
        launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM, args: ['--no-sandbox'] } : {},
      },
    },
  ],
});
