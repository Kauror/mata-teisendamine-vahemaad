import { defineConfig, devices } from '@playwright/test';

// Temporary before/after measurement (not committed). The server is started by _measure/run.sh.
export default defineConfig({
  testDir: '.',
  testMatch: /measure\.spec\.ts/,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: { baseURL: `http://localhost:${process.env.MEASURE_PORT ?? 3100}`, serviceWorkers: 'block' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
