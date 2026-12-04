import type { Page } from './test';

// Arrived at `expected` if the path matches and every query parameter the test
// asked for is there with its value. Parameters the page adds itself are fine:
// a runner writes its run id into the URL (`&run=<uuid>`, runnerSession.ts
// ensureRunIdInCurrentUrl) as soon as it hydrates, and on a warm dev server
// that happens before goto() returns -- which made the Kordamine e2e's retry
// stop with "Could not navigate to /test?...; stopped at /test?...&run=..."
// (audit 4.12 #34).
export function arrivedAt(current: URL, expected: URL) {
  if (current.pathname !== expected.pathname) return false;
  for (const [key, value] of expected.searchParams) {
    if (!current.searchParams.getAll(key).includes(value)) return false;
  }
  return true;
}

export async function navigateStable(page: Page, route: string) {
  const expected = new URL(route, 'http://localhost');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.goto(route);
    } catch (error) {
      const isDevReloadRace = error instanceof Error && error.message.includes('is interrupted by another navigation');
      if (!isDevReloadRace) throw error;
    }
    if (arrivedAt(new URL(page.url()), expected)) return;
  }
  throw new Error(`Could not navigate to ${route}; stopped at ${page.url()}`);
}
