import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    // e2e/*.test.ts: unit tests of the browser suite's own helpers (the
    // browser specs are *.spec.ts and run under Playwright).
    include: ['src/**/*.test.ts', 'e2e/**/*.test.ts', 'scripts/**/*.test.ts'],
    // Each test file runs in its own fork with a fresh in-memory SQLite DB, so
    // integration tests never touch a real database file.
    env: { MATHS_GAME_DB_FILE: ':memory:' },
    // Reward/reconciliation tests build a real better-sqlite3 DB per test; keep
    // them isolated but allow the suite to run in-process.
    pool: 'forks'
  },
  // tsconfig keeps JSX for Next.js; tests that render a component need it compiled.
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') }
  }
});
