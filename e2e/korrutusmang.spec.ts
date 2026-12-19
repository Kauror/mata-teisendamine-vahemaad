import { expect, test, type Page } from './test';
import { authenticateFamily } from './auth';
import { navigateStable } from './navigation';
import { KORRUTUSMANG_EXERCISE_ID } from '../src/lib/korrutusmang/exercise';

// Korrutusmäng offline: Kiur plays the first level to the end, the last answer
// is given without internet, so the round is kept on the phone. When the
// connection comes back the round is sent, and its stars arrive exactly once,
// even when the phone sends the same round again.

const PAGE = '/kiur/korrutusmang';
const PENDING_KEY = 'harjutaja-km-pending-kiur';

type HistoryItem = { id: number; clientAttemptId: string | null; earnedStars: number; rewardSettlementStatus: string; score: number; questionCount: number };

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

// Stars follow the exercise rules only while the parent has the game switched
// on for the child (it starts hidden), so the parent turns it on first.
async function switchOnForKiur(page: Page) {
  await parentLogin(page);
  const cookies = await page.context().cookies();
  const token = cookies.find((cookie) => cookie.name === 'parent_csrf')?.value ?? '';
  const changed = await page.request.patch('/api/parent/learning-exercises', {
    headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'x-csrf-token': decodeURIComponent(token) },
    data: { exerciseId: KORRUTUSMANG_EXERCISE_ID, learner: 'kiur', status: 'permanent' }
  });
  expect(changed.ok(), await changed.text()).toBe(true);
  // The parent leaves; otherwise the child page opens in read-only peek mode.
  await page.context().clearCookies({ name: 'parent_session' });
  await page.context().clearCookies({ name: 'harjutaja_peek' });
}

async function balance(page: Page): Promise<number> {
  const response = await page.request.get('/api/child-dashboard?learner=kiur');
  expect(response.ok()).toBe(true);
  return (await response.json() as { balance: number }).balance;
}

async function roundsInHistory(page: Page, clientRoundId: string): Promise<HistoryItem[]> {
  const response = await page.request.get('/api/history?learner=kiur&topic=korrutusmang&limit=50');
  expect(response.ok()).toBe(true);
  const body = await response.json() as { items: HistoryItem[] };
  return body.items.filter((item) => item.clientAttemptId === `korrutusmang:${clientRoundId}`);
}

const pendingRounds = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), PENDING_KEY);

// World 1, level 1 asks only "3 korvi, igas korvis 2 õuna. Mitu õuna on kokku?"
// with the answer among the buttons: the product of the two numbers.
async function answerCurrent(page: Page) {
  const prompt = (await page.locator('.kmg-prompt').textContent())!.trim();
  const match = /^(\d+) \S+, igas \S+ (\d+) \S+\. Mitu /u.exec(prompt);
  if (!match) throw new Error(`Unknown prompt: ${prompt}`);
  const answer = String(Number(match[1]) * Number(match[2]));
  await page.locator('.kmg-option').filter({ hasText: new RegExp(`^${answer}$`) }).click();
  await expect(page.locator('.kmg-feedback')).toHaveAttribute('data-correct', 'true');
}

test('a round finished offline is kept on the phone and its stars arrive exactly once', async ({ page }) => {
  test.setTimeout(90_000);
  // The current level's node pulses forever (kmg-pulse scales it), so it is
  // never "stable" and a click waits until the test times out. The game turns
  // every animation off for reduced motion; this test is about the offline
  // round, not the animation.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 375, height: 812 });
  await authenticateFamily(page);
  await switchOnForKiur(page);

  const before = await balance(page);
  await navigateStable(page, PAGE);
  await page.getByRole('button', { name: '1. Kadunud korvid' }).click();
  await expect(page.locator('.kmg-sheet-meta')).toContainText('8 ülesannet');
  await page.getByRole('button', { name: 'Alusta' }).click();

  for (let step = 1; step <= 8; step += 1) {
    await expect(page.locator('.kmg-count')).toHaveText(`${step - 1}/8`);
    await answerCurrent(page);
    // The internet goes away before the last "Edasi", which finishes the round.
    if (step === 8) await page.context().setOffline(true);
    await page.locator('.kmg-next').click();
  }

  // The result shows, the round waits on the phone and the child is told so.
  await expect(page.locator('.kmg-result-title')).toHaveText('Tase läbitud!');
  await expect(page.locator('.kmg-result .kmg-result-note[role="status"]')).toContainText('Voor on telefonis hoiul', { timeout: 15_000 });
  const pending = await pendingRounds(page);
  const queued = JSON.parse(pending ?? '[]') as Array<{ kind: string; body: { clientRoundId: string; levelId: string } }>;
  expect(queued).toHaveLength(1);
  expect(queued[0].kind).toBe('finish');
  expect(queued[0].body.levelId).toBe('w1-l1');
  const { clientRoundId } = queued[0].body;
  // Nothing reached the server while offline.
  expect(await balance(page)).toBe(before);
  expect(await roundsInHistory(page, clientRoundId)).toHaveLength(0);

  // Back online: the app sends waiting rounds on the window's online event.
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => pendingRounds(page), { timeout: 15_000 }).toBeNull();

  const saved = await roundsInHistory(page, clientRoundId);
  expect(saved).toHaveLength(1);
  expect(saved[0].score).toBe(8);
  expect(saved[0].questionCount).toBe(8);
  expect(saved[0].rewardSettlementStatus).toBe('eligible');
  expect(saved[0].earnedStars).toBeGreaterThan(0);
  const after = await balance(page);
  expect(after - before).toBeCloseTo(saved[0].earnedStars, 2);

  // The phone sends the same round again (a lost reply looks like this): put
  // it back in the queue and reopen the game, which flushes on opening.
  await page.evaluate(({ key, value }) => window.localStorage.setItem(key, value), { key: PENDING_KEY, value: pending! });
  await navigateStable(page, PAGE);
  await expect(page.getByRole('button', { name: '1. Kadunud korvid' })).toBeVisible();
  await expect.poll(() => pendingRounds(page), { timeout: 15_000 }).toBeNull();
  expect(await roundsInHistory(page, clientRoundId)).toHaveLength(1);
  expect(await balance(page)).toBeCloseTo(after, 2);
});
