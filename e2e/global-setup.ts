import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { chromium, webkit, type Browser, type FullConfig } from '@playwright/test';
import { E2E_DB_DIR, E2E_DB_FILE } from './config';

// Routes that compile slowly on a cold `next dev`. A test that is the first to
// open one of them can spend most of its 10 s expect timeout waiting for the
// compile and fail at a step that is fine (CI 16.12–19.12: "Tee kontrolltöö",
// the textbook preview reading page, the vocabulary study page and test). Opening each once
// here, before any test, moves that cost out of the tests. The ids do not need
// to exist: the page and its client bundle compile either way.
export const WARM_ROUTES = [
  '/kiur',
  '/kiur/inglise-keel',
  '/kiur/inglise-keel/warmup/opi',
  '/kiur/inglise-keel/warmup/test',
  '/kiur/inglise-keel/warmup/lisatest',
  '/kiur/inglise-keel/korda',
  '/vanem',
  '/vanem/halda',
  '/vanem/lisatest/warmup',
  '/vanem/oppetukid/eelvaade/warmup/warmup',
  '/vanem/oppetukid/eelvaade/warmup/warmup/lugemine/warmup',
  '/kiur/loodusopetus/opik/warmup',
  '/kiur/loodusopetus/opik/warmup/lugemine/warmup'
];

// A CI shard installs only the browser it tests (WebKit shards have no
// Chromium), so use whichever one is there. The compile happens on the
// server, so any browser warms it.
async function launchAnyBrowser(): Promise<Browser | null> {
  for (const type of [chromium, webkit]) {
    try {
      return await type.launch();
    } catch {
      // Not installed on this machine; try the next one.
    }
  }
  return null;
}

async function warmRoutes(baseURL: string) {
  const browser = await launchAnyBrowser();
  if (!browser) {
    console.warn('[e2e warm-up] no browser could be launched; skipping warm-up');
    return;
  }
  try {
    const page = await browser.newPage({ baseURL });
    // Every page is behind the family passphrase: without it the middleware
    // redirects to /access and the page is never compiled.
    const signedIn = await page.request.post('/api/access', {
      data: { pin: 'e2e-family-passphrase' },
      headers: { origin: new URL(baseURL).origin }
    });
    if (!signedIn.ok()) {
      console.warn(`[e2e warm-up] family sign-in returned ${signedIn.status()}; skipping warm-up`);
      return;
    }
    for (const route of WARM_ROUTES) {
      const started = Date.now();
      try {
        await page.goto(route, { waitUntil: 'load', timeout: 120_000 });
      } catch (error) {
        // A warm-up miss only costs speed; the tests themselves decide.
        console.warn(`[e2e warm-up] ${route}: ${error instanceof Error ? error.message.split('\n')[0] : error}`);
        continue;
      }
      console.log(`[e2e warm-up] ${route} ${Date.now() - started} ms`);
    }
  } finally {
    await browser.close();
  }
}

// Give the suite one real SQLite file instead of ':memory:'.
//
// Under `next dev`, route handlers are compiled into separate server chunks and
// each one instantiates its own module graph — so with ':memory:' every route
// gets its OWN empty database. /api/history and /api/offline/sync would agree
// while /api/remediation saw no attempts at all, which silently breaks any test
// that writes state through one route and reads it through another. A file is
// shared by every instance, exactly as it is in production.
//
// Deleted before each run so the suite always starts from an empty database.
// The web server is already up here (Playwright starts it before global setup),
// and opens the database file on the first request, after this.
export default async function globalSetup(config: FullConfig) {
  rmSync(E2E_DB_DIR, { recursive: true, force: true });
  mkdirSync(path.dirname(E2E_DB_FILE), { recursive: true });
  if (process.env.E2E_SKIP_WARMUP === '1') return;
  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:3000';
  await warmRoutes(baseURL);
}
