import Database from 'better-sqlite3';
import { expect, test } from './test';
import { authenticateFamily } from './auth';
import { E2E_DB_FILE } from './config';
import { navigateStable } from './navigation';

test.beforeEach(async ({ page }) => authenticateFamily(page));

// Sets the child's balance to exactly `target`, whatever earlier specs left.
function setStars(learner: 'kiur' | 'kirsi', target: number) {
  const sqlite = new Database(E2E_DB_FILE);
  const { total } = sqlite.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM point_ledger WHERE learner = ?').get(learner) as { total: number };
  sqlite.prepare("INSERT INTO point_ledger (learner, amount, source, description, createdAt) VALUES (?, ?, 'manual_adjustment', 'e2e', ?)")
    .run(learner, target - total, new Date().toISOString());
  sqlite.close();
}

test('a child finds the album on home, buys a sticker and finds it in its slot', async ({ page }) => {
  setStars('kirsi', 5);
  await page.setViewportSize({ width: 375, height: 812 });
  await navigateStable(page, '/kirsi');
  // Yesterday's recap may open over home; the link is checked, not clicked.
  await expect(page.getByRole('link', { name: 'Kleepsualbum' })).toHaveAttribute('href', '/kirsi/album');
  await navigateStable(page, '/kirsi/album');

  // The family's own page opens first; this test fills the forest page.
  await expect(page.getByRole('region', { name: /Meie pere/ })).toBeVisible();
  await page.getByRole('button', { name: /^Eesti mets/ }).click();
  const sheet = page.getByRole('region', { name: /Eesti mets/ });
  await expect(sheet.getByText('0/8')).toBeVisible();
  await page.getByRole('button', { name: /Osta kleeps · 3 ⭐/ }).click();

  const reveal = page.getByRole('dialog');
  await expect(reveal.getByRole('heading', { name: /kleeps!/ })).toBeVisible();
  await reveal.getByRole('button', { name: 'Kleebi albumisse' }).click();
  await expect(sheet.getByText('1/8')).toBeVisible();
  await expect(page.getByText(/^Kogutud 1\/\d+ kleepsu$/)).toBeVisible();
  // 5 - 3 leaves 2: not enough for another.
  await expect(page.getByRole('button', { name: 'Puudu: 1 ⭐' })).toBeDisabled();

  // The purchase explains the spent stars in the shop.
  await navigateStable(page, '/kirsi/pood');
  await expect(page.getByText(/Hiljuti ostetud · Kleeps:/)).toBeVisible();
});
