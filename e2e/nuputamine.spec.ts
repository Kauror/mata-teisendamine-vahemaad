import { expect, test, type Page } from './test';
import { authenticateFamilyWithCatalogue } from './auth';
import { navigateStable } from './navigation';

// Nuputamine (logic puzzles): hidden until the parent turns it on per child,
// then a full run on a phone-sized screen whose score the server recomputes.

const SHOTS = process.env.NUPUTAMINE_SHOTS;

async function activeIds(page: Page, learner: string): Promise<string[]> {
  return page.evaluate(async (who) => {
    const response = await fetch(`/api/learning-exercises/active?learner=${who}`);
    return (await response.json() as { exerciseIds: string[] }).exerciseIds;
  }, learner);
}

async function parentLogin(page: Page) {
  await navigateStable(page, '/vanem/halda?tab=harjutused');
  const password = page.getByLabel('Sisesta parool');
  if (await password.count() > 0) {
    await password.click();
    await password.pressSequentially('e2e-parent-password');
    const libraryLoaded = page.waitForResponse((response) => response.url().endsWith('/api/parent/learning-exercises') && response.ok());
    await page.getByRole('button', { name: 'Sisene' }).click();
    await libraryLoaded;
  }
  await expect(page.locator('.learning-compact-row').first()).toBeVisible();
}

for (const learner of ['kirsi', 'kiur'] as const) {
  test(`${learner}: Nuputamine is hidden until the parent turns it on, then plays through`, async ({ page }) => {
    test.setTimeout(120_000);
    // The smallest phone in use (iPhone SE, 1st generation).
    await page.setViewportSize({ width: 320, height: 568 });
    await authenticateFamilyWithCatalogue(page);
    const exerciseId = `${learner}.logic.nuputamine`;

    // Hidden by default: not active, no card, and the page itself refuses.
    // (A retry finds it already switched on by the first attempt.)
    if (test.info().retry === 0) {
      expect(await activeIds(page, learner)).not.toContain(exerciseId);
      await navigateStable(page, `/${learner}/nuputamine`);
      await expect(page.getByRole('heading', { name: 'Harjutus ei ole praegu saadaval' })).toBeVisible();
    }

    // The parent finds it in the exercise library, under Loogika, and turns it on.
    await parentLogin(page);
    const row = page.locator('.learning-compact-row').filter({ has: page.locator('strong', { hasText: 'Nuputamine' }) });
    await expect(row.first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/parent-${learner}.png`, fullPage: true });
    const cookies = await page.context().cookies();
    const token = cookies.find((cookie) => cookie.name === 'parent_csrf')?.value ?? '';
    const changed = await page.request.patch('/api/parent/learning-exercises', {
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'x-csrf-token': decodeURIComponent(token) },
      data: { exerciseId, learner, status: 'permanent' }
    });
    expect(changed.ok(), await changed.text()).toBe(true);
    expect(await activeIds(page, learner)).toContain(exerciseId);
    // The parent leaves; otherwise the child pages open in read-only peek mode.
    await page.context().clearCookies({ name: 'parent_session' });
    await page.context().clearCookies({ name: 'harjutaja_peek' });

    // The child sees the card and plays the eight puzzles.
    await navigateStable(page, `/${learner}`);
    const card = page.getByRole('link', { name: /Nuputamine/ });
    await expect(card).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-${learner}.png`, fullPage: true });
    await expect(card).toHaveAttribute('href', `/${learner}/nuputamine`);
    await navigateStable(page, `/${learner}/nuputamine`);

    let right = 0;
    for (let step = 1; step <= 8; step += 1) {
      // The first puzzle waits for the phone to fetch the catalogue in which
      // the parent has just switched it on.
      await expect(page.locator('.np-kind')).toContainText(`${step}/8`, { timeout: step === 1 ? 30_000 : 10_000 });
      const question = page.locator('.np-question');
      await expect(question).toBeVisible();
      const options = page.locator('.np-option');
      expect(await options.count()).toBeGreaterThanOrEqual(3);

      // Fits a small phone: nothing wider than the screen, the question is
      // above the answers and every answer is a full-size touch target.
      const layout = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.np-option')].map((node) => node.getBoundingClientRect());
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          questionBottom: box('.np-question').bottom,
          firstOptionTop: Math.min(...buttons.map((button) => button.top)),
          smallest: Math.min(...buttons.map((button) => Math.min(button.width, button.height))),
          questionSize: parseFloat(getComputedStyle(document.querySelector('.np-question')!).fontSize),
          lastOptionBottom: Math.max(...buttons.map((button) => button.bottom)) + window.scrollY
        };
      });
      expect(layout.overflow).toBeLessThanOrEqual(0);
      expect(layout.questionBottom).toBeLessThanOrEqual(layout.firstOptionTop);
      expect(layout.smallest).toBeGreaterThanOrEqual(44);
      expect(layout.questionSize).toBeGreaterThanOrEqual(22);
      // The whole puzzle, answers included, is on the first screen.
      expect(layout.lastOptionBottom).toBeLessThanOrEqual(568);
      // The sync pill never covers an answer.
      const pillCovers = await page.evaluate(() => {
        const pill = document.querySelector('.offline-status')?.getBoundingClientRect();
        return Boolean(pill) && [...document.querySelectorAll('.np-option')].some((node) => {
          const box = node.getBoundingClientRect();
          return pill!.top < box.bottom && pill!.bottom > box.top && pill!.left < box.right && pill!.right > box.left;
        });
      });
      expect(pillCovers).toBe(false);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${learner}-${step}-q.png` });

      // A child takes at least 1.5 s a puzzle; faster runs are held as too_fast.
      await page.waitForTimeout(1_700);
      await options.first().click();
      const feedback = page.locator('.np-feedback');
      await expect(feedback).toBeVisible();
      if ((await feedback.getAttribute('class'))!.includes('correct')) right += 1;
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${learner}-${step}-a.png`, fullPage: true });
      await page.locator('.np-next').click();
    }

    // The shared result screen: the score, and each puzzle drawn again.
    await expect(page).toHaveURL(/\/tulemus\?clientId=/);
    await expect(page.getByRole('heading', { name: 'Harjutus tehtud!' })).toBeVisible();
    await expect(page.getByText(`${right} / 8 õiget`)).toBeVisible();
    // The server scored the run itself and found nothing to hold the stars for.
    await expect(page.locator('.offline-stale-chip')).toHaveText('Salvestatud', { timeout: 20_000 });
    await expect(page.locator('.result-held-notice')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${learner}-result.png`, fullPage: true });

    const history = await page.evaluate(async () => (await fetch('/api/history')).json()) as { items?: Array<{ id: number; subject: string; learner: string; score: number; questionCount: number }> } | Array<{ id: number; subject: string; learner: string; score: number; questionCount: number }>;
    const rows = Array.isArray(history) ? history : history.items ?? [];
    const saved = rows.find((entry) => entry.subject === 'loogika' && entry.learner === learner);
    expect(saved, JSON.stringify(history).slice(0, 400)).toBeTruthy();
    expect(saved!.score).toBe(right);
    expect(saved!.questionCount).toBe(8);

    // The saved result draws each puzzle again.
    await navigateStable(page, `/history/${saved!.id}`);
    await expect(page.locator('.result-review-card')).toHaveCount(8);
    await expect(page.locator('.result-review-card').first()).toContainText('Selgitus');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${learner}-history.png`, fullPage: true });
  });
}

test('the parent can try both children’s puzzles from the parent area without saving anything', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 375, height: 812 });
  await authenticateFamilyWithCatalogue(page);
  const isOn = async () => ({ kirsi: (await activeIds(page, 'kirsi')).includes('kirsi.logic.nuputamine'), kiur: (await activeIds(page, 'kiur')).includes('kiur.logic.nuputamine') });
  const activeBefore = await isOn();
  await parentLogin(page);
  await navigateStable(page, '/vanem/halda?tab=sisu');
  await page.getByRole('button', { name: /^Nuputamine/ }).click();
  for (const learner of ['kirsi', 'kiur'] as const) {
    const link = page.getByRole('link', { name: learner === 'kirsi' ? /Proovi Kirsi omi/ : /Proovi Kiuri omi/ });
    await expect(link).toHaveAttribute('href', `/vanem/nuputamine/${learner}`);
  }
  const logicRuns = async () => {
    const body = await page.evaluate(async () => (await fetch('/api/history')).json()) as { items?: Array<{ subject: string }> };
    return (body.items ?? []).filter((entry) => entry.subject === 'loogika').length;
  };
  const runsBefore = await logicRuns();
  for (const learner of ['kirsi', 'kiur'] as const) {
    await navigateStable(page, `/vanem/nuputamine/${learner}`);
    await expect(page.locator('.np-preview-note')).toContainText('ei salvestata');
    for (let step = 1; step <= 8; step += 1) {
      // The first puzzle waits for the phone to fetch the catalogue in which
      // the parent has just switched it on.
      await expect(page.locator('.np-kind')).toContainText(`${step}/8`, { timeout: step === 1 ? 30_000 : 10_000 });
      await page.locator('.np-option').first().click();
      await page.locator('.np-next').click();
    }
    await expect(page.getByText('Midagi ei salvestatud ja tähti ei antud.')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/preview-${learner}.png` });
  }
  // Nothing was switched on or uploaded by trying.
  expect(await isOn()).toEqual(activeBefore);
  expect(await logicRuns()).toBe(runsBefore);
});
