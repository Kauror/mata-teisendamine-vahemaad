import db, { type DatabaseConnection } from '@/lib/db';
import { appClock } from '@/lib/schoolTimetable';

// Practice-history retention (audit 19.12, Security 7): once a night, the
// per-answer detail rows older than two years are removed. Everything the app
// counts, shows as a total or pays out from stays.
//
// What is removed, and why it is safe:
//   english_vocab_events: one row per answered word. Every total the app shows
//   is kept separately in english_vocab_word_stats (updated in the same write
//   as each event), english_vocab_test_rounds, english_vocab_sessions and
//   english_vocab_progress, so no count, star, streak or dashboard reads these
//   rows. Only whole completed sessions are pruned, never part of one or an
//   active one. What an old session loses is the typed wrong answers in its
//   detail view. Whether a word "has history" (import keeps such words instead
//   of deleting them) also reads english_vocab_word_stats, so pruning does
//   not change that decision.
//
// What is deliberately kept, even though it is detailed:
//   attempts (and its questions JSON): the source of reward components, the
//   star ledger projections, leaderboards, streaks, history and offline sync;
//   balances and streaks are derived from these rows on read.
//   kaardimang_rounds, korrutusmang_rounds, textbook_* rounds and sessions,
//   english_unit_test_attempts, remediation_session_items, mistake_pool:
//   achievements, competitions, activity days, progress and the parent views
//   count them on read.

export const RETENTION_YEARS = 2;
const LAST_RUN_KEY = 'practice_history_retention_last';
const RUN_AFTER_MINUTES = 3 * 60; // 03:00 Tallinn, after the day's practice
const CHECK_EVERY_MS = 60 * 60 * 1000;

export type RetentionMode = 'on' | 'dry-run' | 'off';
export type RetentionResult = { cutoff: string; dryRun: boolean; englishVocabEvents: number };

export function retentionMode(value = process.env.PRACTICE_HISTORY_RETENTION): RetentionMode {
  const mode = value?.trim().toLowerCase();
  if (mode === 'off' || mode === 'dry-run') return mode;
  return 'on';
}

export function retentionCutoff(now: Date): string {
  const cutoff = new Date(now.getTime());
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - RETENTION_YEARS);
  return cutoff.toISOString();
}

const OLD_SESSIONS = `
  SELECT id FROM english_vocab_sessions
  WHERE status = 'completed' AND completedAt IS NOT NULL AND completedAt < ?
`;

export function pruneOldPracticeDetail(
  options: { now?: Date; dryRun?: boolean } = {},
  connection: DatabaseConnection = db
): RetentionResult {
  const cutoff = retentionCutoff(options.now ?? new Date());
  const dryRun = Boolean(options.dryRun);
  const count = connection.prepare(`
    SELECT COUNT(*) AS n FROM english_vocab_events
    WHERE createdAt < ? AND sessionId IN (${OLD_SESSIONS})
  `);
  if (dryRun) {
    const { n } = count.get(cutoff, cutoff) as { n: number };
    return { cutoff, dryRun, englishVocabEvents: n };
  }
  const removed = connection.transaction(() => connection.prepare(`
    DELETE FROM english_vocab_events
    WHERE createdAt < ? AND sessionId IN (${OLD_SESSIONS})
  `).run(cutoff, cutoff).changes)();
  return { cutoff, dryRun, englishVocabEvents: removed };
}

function lastRun(): string | null {
  const row = db.prepare('SELECT value FROM parent_settings WHERE key = ?').get(LAST_RUN_KEY) as { value: string } | undefined;
  return row?.value ?? null;
}

function markRun(date: string) {
  db.prepare(`
    INSERT INTO parent_settings (key, value, updatedAt) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
  `).run(LAST_RUN_KEY, date, new Date().toISOString());
}

// One run per Tallinn day, after 03:00. Returns null when nothing was due.
export function runNightlyRetention(now = new Date(), mode = retentionMode()): RetentionResult | null {
  if (mode === 'off') return null;
  const clock = appClock(now);
  if (clock.minutes < RUN_AFTER_MINUTES) return null;
  const today = clock.date;
  if (lastRun() === today) return null;
  const result = pruneOldPracticeDetail({ now, dryRun: mode === 'dry-run' });
  markRun(today);
  return result;
}

// Started from src/instrumentation.ts in the verified production server.
// Logs counts only, never rows.
export function startPracticeHistoryRetentionLoop() {
  if (retentionMode() === 'off') return null;
  const tick = () => {
    try {
      const result = runNightlyRetention();
      if (result) {
        console.log(`Practice history retention${result.dryRun ? ' (dry run)' : ''}: ${result.englishVocabEvents} English word answer rows older than ${result.cutoff}`);
      }
    } catch (error) {
      console.error(`Practice history retention: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const timer = setInterval(tick, CHECK_EVERY_MS);
  timer.unref?.();
  setTimeout(tick, 120_000).unref?.();
  return timer;
}
