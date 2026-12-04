import { expect, test } from './test';
import { authenticateFamily } from './auth';
import { navigateStable } from './navigation';

test.beforeEach(async ({ page }) => authenticateFamily(page));

// Audit 4.12 #19: the points card, timetable, tasks and "Koolis tulemas" all
// arrive after the document and used to push the exercise grid down under the
// child's finger. The page now holds their remembered height from the first
// paint.
test('the exercise grid stays put while the blocks above it load', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const reserveKey = 'harjutaja:home-reserve:kiur';

  // First visit: let everything settle so the page remembers the height.
  await navigateStable(page, '/kiur');
  await expect(page.locator('.achievement-badge').first()).toBeVisible();
  await page.waitForFunction((key) => window.localStorage.getItem(key) !== null, reserveKey, { timeout: 20_000 });

  // Second visit on a slow connection: everything above the grid comes late.
  const slow = async (route: import('@playwright/test').Route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  };
  await page.route(/\/api\/child-dashboard/, slow);
  await page.route(/\/api\/school\?/, slow);
  await page.goto('/kiur', { waitUntil: 'domcontentloaded' });

  const gridTop = () => page.locator('#kiur-exercise-title')
    .evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
  // Measure once the stylesheet applies (DOMContentLoaded does not wait for it).
  await page.waitForFunction(() => {
    const shell = document.querySelector('.child-home-shell');
    return shell !== null && getComputedStyle(shell).display === 'grid';
  });
  const early = await gridTop();

  await expect(page.locator('.achievement-badge').first()).toBeVisible();
  // The reservation is released once the blocks above have settled.
  await page.waitForFunction(
    () => (document.querySelector('.child-home-reserve') as HTMLElement | null)?.style.minHeight === '',
    null,
    { timeout: 20_000 }
  );
  const late = await gridTop();
  console.log(`grid top: first paint ${early.toFixed(1)}, settled ${late.toFixed(1)}`);
  expect(Math.abs(late - early)).toBeLessThanOrEqual(1);
});
