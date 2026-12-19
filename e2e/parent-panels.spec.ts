import { expect, test, type Page } from './test';
import { authenticateFamily } from './auth';
import { navigateStable } from './navigation';

// PAR-10: the parent area used to send 11 requests on open and all 11 again
// after every change. Each panel now loads its own data when its section is
// first shown, so opening Täna asks only for what is on screen: the
// approvals (dashboard, held rewards, task reviews), the Kaardimäng play
// card (the open competition), the children's day (today) and the month's
// trophy line (monthly prize).

const ON_OPEN = [
  // Browser errors on the phones in the last 7 days (audit 19.12), shown only when any.
  '/api/parent/client-errors',
  // Sets a child is about to finish ("Sisu hakkab otsa saama", 19.12), shown only when any.
  '/api/parent/content-runway',
  '/api/parent/dashboard',
  // Täna asks to bind this device to a child until it is bound.
  '/api/parent/device-binding',
  // The approvals card also lists handed-in English unit tests (kontrolltööd).
  '/api/parent/english-unit-tests',
  '/api/parent/held-rewards',
  '/api/parent/kaardimang/competition',
  '/api/parent/monthly-prize',
  '/api/parent/task-reviews',
  // A failed automatic EduPage timetable check is shown on Today (5.12).
  '/api/parent/timetable-sync',
  '/api/parent/today'
];

function recordParentReads(page: Page) {
  const paths: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname.startsWith('/api/parent/')) paths.push(url.pathname);
  });
  return paths;
}

test('opening the parent area loads only the visible panels', async ({ page }) => {
  await authenticateFamily(page);
  await navigateStable(page, '/vanem');
  const reads = recordParentReads(page);
  const password = page.getByLabel('Sisesta parool');
  await password.click();
  await password.pressSequentially('e2e-parent-password');
  const loaded = Promise.all(ON_OPEN.map((path) => page.waitForResponse((response) => response.url().endsWith(path) && response.ok())));
  await page.getByRole('button', { name: 'Sisene' }).click();
  await loaded;
  await expect(page.getByRole('region', { name: 'Vajab sinu otsust' })).toBeVisible();
  await page.waitForTimeout(500);

  expect([...new Set(reads)].sort()).toEqual(ON_OPEN);
  expect(reads.filter((path) => path === '/api/parent/dashboard')).toHaveLength(1);

  // Kairi and Kaur play the map game straight from the front page.
  const mapGame = page.getByRole('region', { name: /Kaardimäng/ });
  await expect(mapGame.getByRole('link', { name: /Mängi Kairina/ })).toHaveAttribute('href', '/vanem/kaardimang/kairi');
  await expect(mapGame.getByRole('link', { name: /Mängi Kaurina/ })).toHaveAttribute('href', '/vanem/kaardimang/kaur');

  // A closed section loads when opened: "Tähed ja karikad" reads the freezes.
  const freezeLoaded = page.waitForResponse((response) => response.url().endsWith('/api/parent/streak-freeze') && response.ok());
  await page.getByRole('button', { name: /^Tähed ja karikad/ }).click();
  await freezeLoaded;

  // Halda → Pood loads the shop only once its tab is picked.
  await page.getByRole('link', { name: 'Halda' }).click();
  await expect(page.getByRole('heading', { name: 'Halda' })).toBeVisible();
  const shopLoaded = page.waitForResponse((response) => response.url().endsWith('/api/parent/store') && response.ok());
  await page.getByRole('button', { name: 'Pood', exact: true }).click();
  await shopLoaded;
  await expect(page.getByRole('region', { name: 'Poe esemed' })).toBeVisible();
});
