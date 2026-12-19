import { expect, test, type Page } from './test';
import { authenticateFamily } from './auth';
import { navigateStable } from './navigation';
import type { DashboardResponse, GameView } from '../src/lib/punktid/api';

// Punktid (parent-only while tested): a parent challenges from the dashboard,
// and the board fills a phone screen under one slim bar. A tap puts a preview
// dot, a second tap on it places it (no "Pane" button). Set PUNKTID_SHOTS=1 to
// keep phone and tablet screenshots in test-results/punktid-shots.

async function signInAsParent(page: Page) {
  await navigateStable(page, '/vanem');
  const password = page.getByLabel('Sisesta parool');
  if (await password.count() > 0) {
    await password.click();
    await password.pressSequentially('e2e-parent-password');
    await page.getByRole('button', { name: 'Sisene' }).click();
  }
  await expect(page.getByRole('link', { name: /Ava Punktid/ })).toBeVisible({ timeout: 30_000 });
}

async function parentHeaders(page: Page) {
  const cookies = await page.context().cookies();
  const token = cookies.find((cookie) => cookie.name === 'parent_csrf')?.value ?? '';
  return { 'content-type': 'application/json', origin: new URL(page.url()).origin, 'x-csrf-token': decodeURIComponent(token) };
}

let counter = 0;
const actionId = () => `e2e-punktid-${Date.now()}-${++counter}`;

async function move(page: Page, seat: string, game: GameView, x: number, y: number) {
  const response = await page.request.post(`/api/parent/punktid/games/${game.id}/moves?seat=${seat}`, {
    data: { move: { kind: 'dot', x, y }, moveCount: game.moveCount, actionId: actionId() },
    headers: await parentHeaders(page)
  });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { game: GameView }).game;
}

// Ends any game Kaur still has running (the run shares one database).
async function clearRunning(page: Page) {
  const dashboard = await (await page.request.get('/api/parent/punktid?seat=kaur')).json() as DashboardResponse;
  for (const game of dashboard.running) {
    await page.request.post(`/api/parent/punktid/games/${game.id}/moves?seat=kaur`, {
      data: { move: { kind: 'surrender' }, moveCount: game.moveCount, actionId: actionId() },
      headers: await parentHeaders(page)
    });
  }
}

// Screen position of a board point, read from the SVG's own viewBox.
async function pointOnScreen(page: Page, x: number, y: number) {
  return page.locator('svg.pk-board').evaluate((svg, point) => {
    const box = (svg as SVGSVGElement).viewBox.baseVal;
    const rect = svg.getBoundingClientRect();
    return { x: rect.left + ((point.x - box.x) / box.width) * rect.width, y: rect.top + ((point.y - box.y) / box.height) * rect.height };
  }, { x, y });
}

async function shot(page: Page, name: string) {
  if (process.env.PUNKTID_SHOTS) await page.screenshot({ path: `test-results/punktid-shots/${name}.png` });
}

test('a parent challenges, the board fills the phone, and a double tap places a dot', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await authenticateFamily(page);
  await signInAsParent(page);
  await clearRunning(page);

  await navigateStable(page, '/vanem/punktid?seat=kaur');
  await page.getByRole('button', { name: 'Mängi Kiuriga' }).click();
  await page.getByRole('button', { name: 'Alusta mängu Kiuriga' }).click();
  await page.waitForURL(/\/vanem\/punktid\/pk_/);
  const gameId = new URL(page.url()).pathname.split('/').pop()!;

  // Kiur (moves first) rings Kaur's dot; the capture is shaded on the board.
  let game = ((await (await page.request.get(`/api/parent/punktid/games/${gameId}?seat=kaur`)).json()) as { game: GameView }).game;
  const kiur: Array<[number, number]> = [[22, 21], [21, 22], [22, 23], [23, 22], [25, 20], [26, 21]];
  const kaur: Array<[number, number]> = [[22, 22], [28, 26], [29, 27], [24, 24], [27, 22]];
  for (let i = 0; i < kiur.length; i += 1) {
    game = await move(page, 'kiur', game, ...kiur[i]);
    if (i < kaur.length) game = await move(page, 'kaur', game, ...kaur[i]);
  }
  game = await move(page, 'kaur', game, 25, 24);
  game = await move(page, 'kiur', game, 24, 21);
  expect(game.scores).toEqual([1, 0]);
  expect(game.turn).toBe(1);

  await page.reload();
  const board = page.locator('svg.pk-board');
  await expect(board).toBeVisible();
  await expect(page.locator('.pk-area')).toHaveCount(1);

  // The board fills the screen under the bar: no framed window.
  const boardBox = (await board.boundingBox())!;
  const barBox = (await page.locator('.pk-bar').boundingBox())!;
  expect(boardBox.width).toBeGreaterThanOrEqual(388);
  expect(boardBox.height).toBeGreaterThanOrEqual(844 - barBox.height - 4);
  expect(barBox.height).toBeLessThanOrEqual(42);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);

  // No Pass and no Pane buttons; Viimane käik and Anna alla are in the bar.
  await expect(page.getByRole('button', { name: 'Pass' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pane' })).toHaveCount(0);
  await expect(page.locator('.pk-bar').getByRole('button', { name: 'Viimane käik' })).toBeVisible();
  await expect(page.locator('.pk-bar').getByRole('button', { name: 'Anna alla' })).toBeVisible();
  // Small icons, each with a 44 px target through its transparent bleed.
  for (const button of await page.locator('.pk-bar .pk-icon').all()) {
    const box = (await button.boundingBox())!;
    const bleed = await button.evaluate((node) => -parseFloat(getComputedStyle(node, '::after').top));
    expect(box.height + 2 * bleed).toBeGreaterThanOrEqual(44);
    expect(box.width + 2 * bleed).toBeGreaterThanOrEqual(44);
  }
  await shot(page, 'phone-1-board');

  // First tap: a preview, nothing sent.
  const target = await pointOnScreen(page, 23, 24);
  await page.mouse.click(target.x, target.y);
  await expect(page.locator('.pk-preview')).toHaveCount(1);
  // No turn or tap hints over the board (KO 19.12).
  await expect(page.locator('.pk-status')).toHaveCount(0);
  await shot(page, 'phone-2-preview');
  const before = ((await (await page.request.get(`/api/parent/punktid/games/${gameId}?seat=kaur`)).json()) as { game: GameView }).game;
  expect(before.moveCount).toBe(game.moveCount);

  // Second tap on the same point places it.
  await page.mouse.click(target.x, target.y);
  await expect(page.locator('.pk-preview')).toHaveCount(0);
  await expect(page.locator('.pk-status')).toHaveCount(0);
  await expect(page.locator('.pk-chip-score[data-turn=true]')).toHaveAttribute('aria-label', /^Kiur: 1, käik$/);
  const after = ((await (await page.request.get(`/api/parent/punktid/games/${gameId}?seat=kaur`)).json()) as { game: GameView }).game;
  expect(after.moveCount).toBe(game.moveCount + 1);
  expect(after.cells[24 * 45 + 23]).toBe('b');
  await shot(page, 'phone-3-placed');

  // Surrender sits behind a confirmation.
  await page.locator('.pk-bar').getByRole('button', { name: 'Anna alla' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Kinnita alla andmine' })).toBeVisible();
  await shot(page, 'phone-4-surrender');
  await page.getByRole('button', { name: 'Ei, mängin edasi' }).click();

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.reload();
  await expect(board).toBeVisible();
  await expect(page.locator('.pk-area')).toHaveCount(1);
  const wide = (await board.boundingBox())!;
  expect(wide.width).toBeGreaterThanOrEqual(1020);
  await shot(page, 'tablet-1-board');

  await clearRunning(page);
});
