// Retries keep one bad run of a browser test from failing CI, but a test that
// passes only on its second attempt still has something wrong with it -- the
// WebKit device-binding and Eluka demo tests failed their first attempt on
// almost every run for weeks, and nothing said so (audit 4.12 #34). This turns
// every retried-then-passed test into a GitHub warning annotation and a line in
// the job summary, so a green run still shows its flakes.

export type FlakyTest = {
  project: string;
  title: string;
  file: string;
  line: number;
  // The first failed attempt's error, first line only.
  firstError: string;
};

function escapeData(value: string) {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeProperty(value: string) {
  return escapeData(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

function firstLine(text: string) {
  // Playwright error messages carry terminal colour codes.
  const plain = text.replace(/\u001b\[[0-9;]*m/g, '');
  return (plain.split('\n').find((line) => line.trim().length > 0) ?? '').trim().slice(0, 300);
}

export function describeError(message: string | undefined) {
  return message ? firstLine(message) : 'no error text';
}

export function flakyAnnotations(tests: FlakyTest[]) {
  return tests.map((test) => (
    `::warning file=${escapeProperty(test.file)},line=${test.line},title=${escapeProperty('Flaky e2e test (passed only on retry)')}::`
    + escapeData(`[${test.project}] ${test.title} -- first attempt: ${test.firstError}`)
  ));
}

export function flakySummary(tests: FlakyTest[], label: string) {
  if (tests.length === 0) return `### E2E ${label}: no flaky tests\n`;
  const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  return [
    `### E2E ${label}: ${tests.length} flaky ${tests.length === 1 ? 'test' : 'tests'} (failed, then passed on retry)`,
    '',
    '| Browser | Test | First attempt |',
    '|---|---|---|',
    ...tests.map((test) => `| ${cell(test.project)} | ${cell(`${test.file}:${test.line} ${test.title}`)} | ${cell(test.firstError)} |`),
    ''
  ].join('\n');
}
