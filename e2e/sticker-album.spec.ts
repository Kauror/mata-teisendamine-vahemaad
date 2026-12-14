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

test('a child gifts a sticker to the other child for 1 star', async ({ page }) => {
  setStars('kiur', 4);
  await page.setViewportSize({ width: 375, height: 812 });
  await navigateStable(page, '/kiur/album');
  await page.getByRole('button', { name: /^Kosmos/ }).click();
  await page.getByRole('button', { name: /Osta kleeps · 3 ⭐/ }).click();
  const reveal = page.getByRole('dialog');
  const name = (await reveal.locator('p').first().textContent())!.trim();
  await reveal.getByRole('button', { name: 'Kleebi albumisse' }).click();

  // Open the sticker, ask to gift it, confirm.
  const sheet = page.getByRole('region', { name: /Kosmos/ });
  await sheet.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  const opened = page.getByRole('dialog');
  await opened.getByRole('button', { name: 'Kingi Kirsile · 1 ⭐' }).click();
  await expect(opened.getByText(/See läheb sinu albumist ära ja maksab 1 ⭐/)).toBeVisible();
  if (process.env.ALBUM_SHOTS) await page.screenshot({ path: `${process.env.ALBUM_SHOTS}/02-gift-confirm.png` });
  await opened.getByRole('button', { name: /Jah, kingi · 1 ⭐/ }).click();
  await expect(page.getByRole('heading', { name: 'Kingitud! 🎁' })).toBeVisible();
  await expect(page.getByText(`${name} on nüüd Kirsi albumis.`)).toBeVisible();
  if (process.env.ALBUM_SHOTS) await page.screenshot({ path: `${process.env.ALBUM_SHOTS}/03-gifted.png` });
  await page.getByRole('button', { name: 'Tore' }).click();
  // 4 - 3 - 1 = 0, and the slot is empty again.
  await expect(page.locator('.store-balance')).toHaveText('⭐ 0');
  await expect(sheet.getByText('0/8')).toBeVisible();

  // Kirsi finds it in her album, marked as a gift from Kiur.
  await navigateStable(page, '/kirsi/album');
  await page.getByRole('button', { name: /^Kosmos/ }).click();
  const gift = page.getByRole('region', { name: /Kosmos/ }).getByRole('button', { name: new RegExp(`^${name}.*kingitus Kiurilt$`) });
  await expect(gift).toBeVisible();
  if (process.env.ALBUM_SHOTS) await page.screenshot({ path: `${process.env.ALBUM_SHOTS}/04-receiver-album.png` });
  await gift.click();
  await expect(page.getByRole('dialog').getByText('🎁 Kingitus Kiurilt')).toBeVisible();
  if (process.env.ALBUM_SHOTS) await page.screenshot({ path: `${process.env.ALBUM_SHOTS}/05-receiver-opened.png` });
});
