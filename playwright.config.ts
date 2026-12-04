import { defineConfig, devices } from '@playwright/test';
import { createHash } from 'node:crypto';
import { E2E_DB_FILE, E2E_SCHOOL_FEED_TOKEN } from './e2e/config';

// Browser-level release evidence (RTM-006). Runs the app in a real Chromium and
// WebKit against a dev server. Full offline / service-worker certification also
// requires a production build served over HTTPS and on-device iOS checks (see
// README) — this suite covers the boot, routing and access-gate paths that unit
// tests cannot exercise in a browser.
export default defineConfig({
  testDir: './e2e',
  // Only the browser specs: e2e/*.test.ts are vitest unit tests of the helpers.
  testMatch: /.*\.spec\.ts/,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // One retry keeps a single bad attempt from failing CI, but it is never
  // silent: e2e/flaky-reporter.ts reports every test that passed only on its
  // retry as a warning annotation and in the job summary (audit 4.12 #34).
  retries: process.env.CI ? 1 : 0,
  // The dev-server fixture intentionally shares one in-memory database and
  // authentication rate limiter across both browser projects. Serial workers
  // keep login and restoration evidence independent instead of cross-throttled.
  workers: 1,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }], ['./e2e/flaky-reporter.ts']]
    : [['list'], ['./e2e/flaky-reporter.ts']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry'
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } }
  ],
  webServer: {
    // Reuse the Node runtime that launched Playwright. This avoids a second
    // package-manager shim and keeps local/CI server startup deterministic.
    command: `"${process.execPath}" node_modules/next/dist/bin/next dev`,
    url: 'http://localhost:3000/access',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      // A real file, not ':memory:'. See e2e/global-setup.ts: under `next dev`
      // each route handler gets its own module instance, so ':memory:' gives
      // every route a separate empty database.
      MATHS_GAME_DB_FILE: E2E_DB_FILE,
      // Keeps compiled routes for the whole run (next.config.ts).
      HARJUTAJA_E2E_DEV: '1',
      NEXT_TELEMETRY_DISABLED: '1',
      OFFLINE_PROTOCOL_V2_ENABLED: '1',
      APP_ORIGIN: 'http://localhost:3000',
      APP_SESSION_SECRET_CURRENT: 'e2e-session-secret-with-at-least-thirty-two-bytes',
      APP_ACCESS_PIN_HASH: 'scrypt$v=1$N=16384,r=8,p=1$CmO5D6zhaeWjWLkyuNBXgw$V1f-JtGInwY1cCau3S2iS1PdwC2Uo_2XdYCgdqdyZQs',
      SCHOOL_FEED_TOKEN_SHA256: createHash('sha256').update(E2E_SCHOOL_FEED_TOKEN).digest('hex'),
      PARENT_PASSWORD_HASH: 'scrypt$v=1$N=16384,r=8,p=1$vPQPNlFVAOE0K4jvsgU2eQ$Fj3ktEJSm6cG_BI2gTvaBAd36_36pbx7ke8Ewg6j86c'
    }
  }
});
