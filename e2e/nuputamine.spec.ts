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
    await page.setViewportSize({ width: 375, height: 812 });
    await authenticateFamilyWithCatalogue(page);
    const exerciseId = `${learner}.logic.nuputamine`;

    // Hidden by default: not active, no card, and the page itself refuses.
    expect(await activeIds(page, learner)).not.toContain(exerciseId);
    await navigateStable(page, `/${learner}/nuputamine`);
    await expect(page.getByRole('heading', { name: 'Harjutus ei ole praegu saadaval' })).toBeVisible();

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

    page.on('response', async (response) => { if (response.url().includes('/api/offline/') && process.env.NUPUTAMINE_DEBUG) console.log(response.url(), response.status(), ((await response.text().catch(() => "")).match(/"(reasonCode|rewardSettlementStatus|reviewReasonCode|message|status)":"[^"]*"/g) ?? []).join(" ")); });
    let right = 0;
    for (let step = 1; step <= 8; step += 1) {
      await expect(page.locator('.np-kind')).toContainText(`${step}/8`);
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
      expect(layout.questionSize).toBeGreaterThanOrEqual(25);
      // The whole puzzle, answers included, is on the first screen.
      expect(layout.lastOptionBottom).toBeLessThanOrEqual(812);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${learner}-${step}-q.png` });

      await options.first().click();
      const feedback = page.locator('.np-feedback');
      await expect(feedback).toBeVisible();
      if ((await feedback.getAttribute('class'))!.includes('correct')) right += 1;
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${learner}-${step}-a.png`, fullPage: true });
      await page.locator('.np-next').click();
    }

    await expect(page.getByRole('heading', { name: 'Tulemus' })).toBeVisible();
    await expect(page.locator('.sprint-result-stat-value').first()).toHaveText(`${right}/8`);
    // The server has scored the run itself and answered with the stars.
    await expect(page.locator('.sprint-result-stat-value').nth(1)).toHaveText(/^\+\d/, { timeout: 20_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${learner}-result.png`, fullPage: true });

    const history = await page.evaluate(async () => (await fetch('/api/history')).json()) as { attempts?: Array<{ id: number; subject: string; learner: string; score: number; questionCount: number }> } | Array<{ id: number; subject: string; learner: string; score: number; questionCount: number }>;
    const rows = Array.isArray(history) ? history : history.attempts ?? [];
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
