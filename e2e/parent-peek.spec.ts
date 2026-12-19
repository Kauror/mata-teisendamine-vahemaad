import Database from 'better-sqlite3';
import { expect, test, type Page } from './test';
import { E2E_DB_FILE } from './config';
import { authenticateFamily } from './auth';
import { navigateStable } from './navigation';

// Peek mode: a parent checking a child's screen must not consume the one-shot
// notifications waiting there. The rule only exists in the browser — cookie,
// localStorage, hydration — so it is asserted on the real screen.

const RECAP_KEY_KIUR = 'harjutaja:points-recap:kiur';

async function signInAsParent(page: Page) {
  await navigateStable(page, '/vanem');
  const password = page.getByLabel('Sisesta parool');
  if (await password.count() > 0) {
    await password.click();
    await password.pressSequentially('e2e-parent-password');
    const dashboardLoaded = page.waitForResponse((response) => response.url().endsWith('/api/parent/dashboard') && response.ok());
    await page.getByRole('button', { name: 'Sisene' }).click();
    await dashboardLoaded;
  }
  // Let the parent hub finish rendering before navigating away. Leaving while
  // `next dev` is still streaming it aborts the page's HMR chunk request, which
  // surfaces as an unhandled ChunkLoadError in WebKit.
  await expect(page.getByRole('region', { name: 'Vajab sinu otsust' })).toBeVisible();
}

function recapDialog(page: Page) {
  return page.locator('.points-recap');
}

function peekBanner(page: Page) {
  return page.locator('.peek-banner');
}

// "Opening the page again" — a reload rather than a second goto to the same
// route, which under `next dev` races the compiler and drops HMR chunks.
async function reopenPage(page: Page) {
  await page.reload();
}

async function readRecapMarker(page: Page) {
  return page.evaluate((key) => window.localStorage.getItem(key), RECAP_KEY_KIUR);
}

// Dismisses whatever recap branch is showing — the button label depends on
// whether the child earned anything yesterday.
async function dismissRecap(page: Page) {
  await expect(recapDialog(page)).toBeVisible();
  await recapDialog(page).getByRole('button').click();
  await expect(recapDialog(page)).toBeHidden();
}

// The recap only opens when there is something to say. Since holiday mode
// (19.12) a missed weekend, holiday or first-ever day stays quiet, so on an
// empty database the recap would depend on the calendar. A star each child
// "earned" yesterday makes it open on every day the suite runs.
function seedYesterdayStar() {
  // Yesterday in the family's Tallinn calendar, mid-morning UTC.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Tallinn' }).format(new Date());
  const yesterdayNoon = new Date(`${today}T10:00:00Z`);
  yesterdayNoon.setUTCDate(yesterdayNoon.getUTCDate() - 1);
  const sqlite = new Database(E2E_DB_FILE);
  try {
    for (const learner of ['kiur', 'kirsi']) {
      const seeded = sqlite.prepare("SELECT 1 FROM point_ledger WHERE learner = ? AND description = 'e2e-recap' AND createdAt = ?").get(learner, yesterdayNoon.toISOString());
      if (!seeded) {
        sqlite.prepare("INSERT INTO point_ledger (learner, amount, source, description, createdAt) VALUES (?, 1, 'manual_adjustment', 'e2e-recap', ?)").run(learner, yesterdayNoon.toISOString());
      }
    }
  } finally {
    sqlite.close();
  }
}

test.beforeEach(async ({ page }) => {
  // After signing in: the server creates the database on its first request.
  await authenticateFamily(page);
  seedYesterdayStar();
});

test('a child dismissing the recap spends it, and sees no parent banner', async ({ page }) => {
  await navigateStable(page, '/kiur');

  // Wait for the recap before asserting the banner's absence: both are decided
  // after hydration, so a premature "no banner" would pass even if broken.
  await expect(recapDialog(page)).toBeVisible();
  await expect(peekBanner(page)).toHaveCount(0);
  expect(await readRecapMarker(page)).toBeNull();

  await dismissRecap(page);
  expect(await readRecapMarker(page)).not.toBeNull();

  // Spent: it does not come back for the child on this device.
  await reopenPage(page);
  await expect(recapDialog(page)).toHaveCount(0);
});

test('a signed-in parent is told they are peeking, and leaves the recap unspent', async ({ page }) => {
  await signInAsParent(page);
  await navigateStable(page, '/kirsi');

  await expect(peekBanner(page)).toContainText('Vaatlusrežiim');

  // The parent can read and close the recap; the marker must stay untouched, so
  // the child still gets it the next time they open their page.
  const key = 'harjutaja:points-recap:kirsi';
  await dismissRecap(page);
  expect(await page.evaluate((storageKey) => window.localStorage.getItem(storageKey), key)).toBeNull();

  await reopenPage(page);
  await expect(recapDialog(page)).toBeVisible();
});

test('the parent can drop into the child view and back, and only then spends the notice', async ({ page }) => {
  await signInAsParent(page);
  await navigateStable(page, '/kiur');
  await expect(peekBanner(page)).toContainText('Vaatlusrežiim');

  // The recap modal covers the banner, so clear it first — as the parent, which
  // must leave it unspent.
  await dismissRecap(page);
  expect(await readRecapMarker(page)).toBeNull();

  await page.getByRole('button', { name: 'Vaata nagu laps' }).click();
  await expect(peekBanner(page)).toContainText('Nagu laps');

  // The opt-out survives the navigation, so this second dismissal is the child's
  // and does spend the notice.
  await reopenPage(page);
  await expect(peekBanner(page)).toContainText('Nagu laps');
  await dismissRecap(page);
  expect(await readRecapMarker(page)).not.toBeNull();

  await page.getByRole('button', { name: 'Tagasi vaatlusesse' }).click();
  await expect(peekBanner(page)).toContainText('Vaatlusrežiim');
});

test('the review bar is on every child page, links back to the parent area, and stays out of it', async ({ page }) => {
  await signInAsParent(page);
  // The parent area links to the children's home page, and has no bar of its own.
  await expect(page.getByRole('link', { name: '← Avaleht' })).toHaveAttribute('href', '/');
  await expect(peekBanner(page)).toHaveCount(0);

  // Pages that used to have no banner: the home page, the shop, the history.
  for (const path of ['/', '/kiur/pood', '/history?child=kiur']) {
    await navigateStable(page, path);
    await expect(peekBanner(page), path).toContainText('Vaatlusrežiim');
    await expect(peekBanner(page).getByRole('link', { name: 'Vanema ala' }), path).toHaveAttribute('href', '/vanem');
  }
});

