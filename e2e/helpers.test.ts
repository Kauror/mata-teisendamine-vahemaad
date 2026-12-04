import { describe, expect, it } from 'vitest';
import { describeError, flakyAnnotations, flakySummary } from './flakyReport';
import { arrivedAt } from './navigation';
import { isWebKitNavigationNoise } from './test';

const at = (url: string) => new URL(url, 'http://localhost');

describe('navigateStable arrival', () => {
  it('accepts a parameter the page adds itself, such as the run id', () => {
    const route = '/test?learner=kiur&topic=ring-ja-ringjoon&count=15&seed=20260726';
    expect(arrivedAt(at(`${route}&run=068405f6-18cb-456d-a195-3f672e4b5623`), at(route))).toBe(true);
    expect(arrivedAt(at(route), at(route))).toBe(true);
  });

  it('still rejects another page, a dropped parameter or a changed value', () => {
    expect(arrivedAt(at('/vale-seade?laps=kirsi'), at('/kirsi'))).toBe(false);
    expect(arrivedAt(at('/test?learner=kiur'), at('/test?learner=kiur&seed=1'))).toBe(false);
    expect(arrivedAt(at('/test?learner=kirsi'), at('/test?learner=kiur'))).toBe(false);
    expect(arrivedAt(at('/access'), at('/kiur'))).toBe(false);
  });
});

describe('flaky test report', () => {
  const flaky = {
    project: 'webkit',
    title: 'a phone bound to Kiur stops at Kirsi, a parent can switch it',
    file: 'e2e/device-binding.spec.ts',
    line: 25,
    firstError: describeError('\u001b[31mTest timeout of 30000ms exceeded.\u001b[39m\n\nmore')
  };

  it('keeps the first line of the first error, without colour codes', () => {
    expect(flaky.firstError).toBe('Test timeout of 30000ms exceeded.');
    expect(describeError(undefined)).toBe('no error text');
  });

  it('turns each flaky test into a GitHub warning with escaped properties', () => {
    const [line] = flakyAnnotations([flaky]);
    expect(line.startsWith('::warning file=e2e/device-binding.spec.ts,line=25,title=Flaky e2e test (passed only on retry)::')).toBe(true);
    expect(line).toContain('[webkit] a phone bound to Kiur stops at Kirsi, a parent can switch it -- first attempt: Test timeout');
    // A comma or colon in a property would end it early; a newline in the message would cut it.
    const [odd] = flakyAnnotations([{ ...flaky, file: 'e2e/a,b:c.spec.ts', firstError: 'one\ntwo 100%' }]);
    expect(odd).toContain('file=e2e/a%2Cb%3Ac.spec.ts,');
    expect(odd).toContain('one%0Atwo 100%25');
  });

  it('writes a summary table, and says so when nothing was flaky', () => {
    expect(flakySummary([], 'webkit 1/4')).toBe('### E2E webkit 1/4: no flaky tests\n');
    const summary = flakySummary([flaky, { ...flaky, title: 'pipe | in title' }], 'webkit 1/4');
    expect(summary).toContain('2 flaky tests');
    expect(summary).toContain('| webkit | e2e/device-binding.spec.ts:25 a phone bound');
    expect(summary).toContain('pipe \\| in title');
  });
});

describe('WebKit navigation noise', () => {
  it('recognises a cancelled fetch in both spellings Playwright reports, in WebKit only', () => {
    const full = 'Fetch API cannot load http://localhost:3000/api/offline/ping due to access control checks.';
    const split = '/localhost:3000/api/offline/ping due to access control checks.';
    expect(isWebKitNavigationNoise(full, 'webkit')).toBe(true);
    expect(isWebKitNavigationNoise(split, 'webkit')).toBe(true);
    expect(isWebKitNavigationNoise('/localhost:3000/?_rsc=_mjR7 due to access control checks.', 'webkit')).toBe(true);
    expect(isWebKitNavigationNoise('', 'webkit')).toBe(true);
    expect(isWebKitNavigationNoise(full, 'chromium')).toBe(false);
    expect(isWebKitNavigationNoise('TypeError: undefined is not an object', 'webkit')).toBe(false);
    expect(isWebKitNavigationNoise('Fetch API cannot load https://example.com/x due to access control checks.', 'webkit')).toBe(false);
  });
});
