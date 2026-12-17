import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { authenticateFamilyWithCatalogue } from './auth';
import { navigateStable } from './navigation';

// The runners with a start screen or their own clock (review 10.12, PR 7b):
// a run starts, survives a reload, finishes once and then opens its result.

// A run is made from the device's catalogue: on a fresh browser, wait for the
// first sync, or the runner rightly asks for the internet.
test.beforeEach(async ({ page }) => authenticateFamilyWithCatalogue(page));

// A finished run is gone from the device's open runs: the same address opens
// the saved result instead.
async function expectRunFinalized(page: Page) {
  const runId = new URL(page.url()).searchParams.get('run');
  expect(runId).toBeTruthy();
  await page.reload();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 20_000 }).toBe('/tulemus');
  expect(new URL(page.url()).searchParams.get('clientId')).toBe(runId);
}

// Pairs the first open picture or word with the last open answer until a
// pair is wrong, which ends a sprint.
async function playUntilWrongPair(page: Page, resultHeading: string) {
  const heading = page.getByRole('heading', { name: resultHeading });
  for (let step = 0; step < 40 && !await heading.isVisible(); step += 1) {
    const columns = page.locator('.word-column');
    await columns.nth(0).locator('button:enabled').first().click();
    await columns.nth(1).locator('button:enabled').last().click();
  }
  await expect(heading).toBeVisible();
}

test('Kiur reading: start, resume after a reload, finish five texts', async ({ page }) => {
  await navigateStable(page, '/kiur/lugemine');
  await page.getByRole('button', { name: 'Alusta' }).click();
  await expect(page.getByRole('button', { name: 'Olen lugenud' })).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('run')).toBeTruthy();

  await page.getByRole('button', { name: 'Olen lugenud' }).click();
  await page.locator('.choice-answer-button').first().click();
  await expect(page.getByRole('button', { name: 'Järgmine' })).toBeVisible();
  // Let the autosave land, then reload: the run reopens on the same answer.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Järgmine' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Järgmine' }).click();

  for (let task = 1; task < 5; task += 1) {
    await page.getByRole('button', { name: 'Olen lugenud' }).click();
    await page.locator('.choice-answer-button').first().click();
    await page.getByRole('button', { name: 'Järgmine' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Tulemus' })).toBeVisible();
  await expectRunFinalized(page);
});

test('Kirsi picture and word: a start screen, then a sprint to the first wrong pair', async ({ page }) => {
  await navigateStable(page, '/kirsi/lugemine/pilt-ja-sona');
  await expect(page.getByRole('heading', { name: 'Pilt ja sõna' })).toBeVisible();
  await page.getByRole('button', { name: 'Alusta' }).click();
  await expect(page.locator('.matching-hud')).toBeVisible();
  await playUntilWrongPair(page, 'Tulemus');
  await expectRunFinalized(page);
});

test('Kiur English sprint: plays to the first wrong pair', async ({ page }) => {
  await navigateStable(page, '/kiur/inglise-keel/sprint');
  await expect(page.locator('.matching-hud')).toBeVisible();
  // The clock waits for "Alusta".
  await page.waitForTimeout(2000);
  await expect(page.locator('.matching-hud')).toContainText('Aeg: 12s');
  await page.getByRole('button', { name: /Alusta/ }).click();
  await playUntilWrongPair(page, 'Sprint lõppes');
  await expectRunFinalized(page);
});

test('Kiur English sprint: a run that times out untouched is not saved', async ({ page }) => {
  // The sprint's 12 seconds run only while the page is visible.
  test.setTimeout(90_000);
  await navigateStable(page, '/kiur/inglise-keel/sprint');
  await expect(page.locator('.matching-hud')).toBeVisible();
  await page.getByRole('button', { name: /Alusta/ }).click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toBe('/kiur/inglise-keel');
});
