import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Temporary before/after measurement (not committed).
const LABEL = process.env.MEASURE_LABEL ?? 'x';
const OUT = path.resolve('_measure/out', LABEL);
mkdirSync(OUT, { recursive: true });

const PROPS = [
  'display', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'float', 'clear', 'box-sizing',
  'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-top-color',
  'border-right-color', 'border-bottom-color', 'border-left-color', 'border-top-left-radius', 'border-bottom-right-radius',
  'outline-style', 'outline-width', 'outline-color', 'outline-offset',
  'color', 'background-color', 'background-image', 'background-size', 'background-position', 'opacity', 'visibility',
  'box-shadow', 'text-shadow', 'filter', 'backdrop-filter', 'transform', 'transform-origin', 'clip-path', 'mask-image',
  'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-align',
  'text-decoration-line', 'white-space', 'word-break', 'overflow-wrap', 'text-overflow', 'vertical-align',
  'overflow-x', 'overflow-y', 'cursor', 'pointer-events', 'user-select',
  'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'justify-content', 'align-items', 'align-self',
  'align-content', 'justify-items', 'justify-self', 'order', 'row-gap', 'column-gap',
  'grid-template-columns', 'grid-template-rows', 'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end',
  'grid-auto-flow', 'place-items',
  'animation-name', 'animation-duration', 'animation-timing-function', 'animation-iteration-count', 'animation-delay',
  'transition-property', 'transition-duration', 'content', 'list-style-type', 'table-layout', 'border-collapse',
  'border-spacing', 'object-fit', 'aspect-ratio', 'inset-inline-start', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray',
  'isolation', 'mix-blend-mode', 'contain', 'will-change', 'scroll-margin-top', 'accent-color', 'appearance'
];

async function freeze(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const animation of document.getAnimations()) {
      animation.pause();
      animation.currentTime = 0;
    }
  });
}

async function dump(page: Page, name: string) {
  await freeze(page);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true, animations: 'disabled' });
  await freeze(page);
  const styles = await page.evaluate((props) => {
    const out: Record<string, string> = {};
    const walk = (el: Element, key: string) => {
      for (const pseudo of [null, '::before', '::after'] as const) {
        const cs = getComputedStyle(el, pseudo);
        if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue;
        out[key + (pseudo ?? '') + ' ' + (el.getAttribute('class') ?? '')] = props.map((p) => cs.getPropertyValue(p)).join('\u0001');
      }
      Array.from(el.children).forEach((child, index) => walk(child, `${key}>${child.tagName.toLowerCase()}[${index}]`));
    };
    walk(document.body, 'body');
    return out;
  }, PROPS);
  writeFileSync(path.join(OUT, `${name}.styles.json`), JSON.stringify({ props: PROPS, styles }));
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600);
}

async function cssBytes(page: Page, url: string) {
  const sheets: { url: string; bytes: number; encoded: number }[] = [];
  page.on('response', async (response) => {
    if (response.request().resourceType() !== 'stylesheet') return;
    const body = await response.body().catch(() => Buffer.alloc(0));
    const sizes = await response.request().sizes().catch(() => ({ responseBodySize: -1 }));
    sheets.push({ url: new URL(response.url()).pathname, bytes: body.length, encoded: sizes.responseBodySize });
  });
  await page.goto(url);
  await settle(page);
  return sheets;
}

async function familySignIn(page: Page) {
  await page.goto('/access');
  const input = page.getByLabel('Sisesta pere parool');
  const enter = page.getByRole('button', { name: 'Sisene' });
  await expect(async () => {
    await input.fill('');
    await input.click();
    await input.pressSequentially('e2e-family-passphrase');
    await expect(enter).toBeEnabled({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await enter.click();
  await expect(page.getByRole('link', { name: 'Kiur', exact: true })).toBeVisible();
}

async function parentSignIn(page: Page) {
  await page.goto('/vanem');
  const password = page.getByLabel('Sisesta parool');
  await expect(password).toBeVisible();
  await password.click();
  await password.pressSequentially('e2e-parent-password');
  await page.getByRole('button', { name: 'Sisene' }).click();
  await expect(password).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-16T10:00:00+02:00'));
  await page.addInitScript(() => {
    let seed = 42;
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
  });
  await page.setViewportSize({ width: 360, height: 800 });
});

test('measure', async ({ page, browser }) => {
  // Bytes of CSS each route downloads on a cold load (fresh context, no cache).
  const bytes: Record<string, unknown> = {};
  await familySignIn(page);
  const parentLoginBytes = await (async () => {
    const context = await browser.newContext({ storageState: await page.context().storageState() });
    const fresh = await context.newPage();
    const result = await cssBytes(fresh, '/vanem');
    await context.close();
    return result;
  })();
  bytes['/vanem (parent login)'] = parentLoginBytes;
  await parentSignIn(page);
  const state = await page.context().storageState();
  const cookie = state.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  writeFileSync(path.join(OUT, 'headers.json'), JSON.stringify({ Cookie: cookie }));
  for (const url of ['/', '/kiur', '/kiur/korrutusmang', '/vanem', '/vanem/halda', '/vanem/seaded']) {
    const context = await browser.newContext({ storageState: state, viewport: { width: 360, height: 800 } });
    const fresh = await context.newPage();
    bytes[url] = await cssBytes(fresh, url);
    await context.close();
  }
  writeFileSync(path.join(OUT, 'css-bytes.json'), JSON.stringify(bytes, null, 2));

  // Screens and computed styles.
  await page.goto('/');
  await settle(page);
  await dump(page, 'home');

  await page.goto('/kiur');
  await settle(page);
  await dump(page, 'kiur');

  await page.goto('/kiur/korrutusmang');
  await expect(page.locator('.kmg-node').first()).toBeVisible();
  await settle(page);
  await dump(page, 'km-map');
  await page.locator(".kmg-node:not([data-state='locked'])").first().click();
  await expect(page.locator('.kmg-sheet')).toBeVisible();
  await page.waitForTimeout(600);
  await dump(page, 'km-intro');
  await page.locator('.kmg-sheet .kmg-primary').click();
  await expect(page.locator('.kmg-play')).toBeVisible();
  await page.waitForTimeout(800);
  await dump(page, 'km-level');

  await page.goto('/vanem');
  await settle(page);
  await dump(page, 'vanem-tana');

  await page.goto('/vanem/halda');
  await settle(page);
  await dump(page, 'vanem-halda');
  // Every Halda section open, so the panels inside are compared too.
  const toggles = page.locator('button[aria-expanded="false"]');
  for (let i = 0; i < 25 && await toggles.count() > 0; i += 1) {
    await toggles.first().click();
    await page.waitForTimeout(400);
  }
  await settle(page);
  await dump(page, 'vanem-halda-open');

  await page.goto('/vanem/seaded');
  await settle(page);
  await dump(page, 'vanem-seaded');
});
