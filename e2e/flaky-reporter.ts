import { appendFileSync } from 'node:fs';
import path from 'node:path';
import type { FullConfig, Reporter, Suite } from '@playwright/test/reporter';
import { describeError, flakyAnnotations, flakySummary, type FlakyTest } from './flakyReport';

// See flakyReport.ts. Prints a warning annotation per flaky test and, on
// GitHub Actions, appends a table to the job summary.
export default class FlakyReporter implements Reporter {
  private root: Suite | null = null;
  private rootDir = process.cwd();

  onBegin(config: FullConfig, suite: Suite) {
    this.root = suite;
    this.rootDir = config.rootDir;
  }

  onEnd() {
    if (!this.root) return;
    const flaky: FlakyTest[] = this.root.allTests()
      .filter((test) => test.outcome() === 'flaky')
      .map((test) => {
        const failed = test.results.find((result) => result.status !== 'passed' && result.status !== 'skipped');
        return {
          project: test.parent.project()?.name ?? '',
          title: test.titlePath().slice(3).join(' › ') || test.title,
          file: path.relative(process.cwd(), test.location.file).split(path.sep).join('/'),
          line: test.location.line,
          firstError: describeError(failed?.error?.message ?? failed?.status)
        };
      });
    if (process.env.GITHUB_ACTIONS) {
      for (const line of flakyAnnotations(flaky)) console.log(line);
      const summaryFile = process.env.GITHUB_STEP_SUMMARY;
      if (summaryFile) appendFileSync(summaryFile, flakySummary(flaky, process.env.E2E_SHARD_LABEL ?? path.basename(this.rootDir)));
    } else if (flaky.length > 0) {
      console.log(`\n${flaky.length} flaky (passed only on retry):`);
      for (const test of flaky) console.log(`  [${test.project}] ${test.file}:${test.line} ${test.title} -- ${test.firstError}`);
    }
  }

  printsToStdio() {
    return false;
  }
}
