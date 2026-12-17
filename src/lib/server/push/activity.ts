import db from '@/lib/db';
import { addAppDays, isoToAppDate } from '@/lib/appDate';
import type { ChildLearner } from '@/lib/auth/deviceBinding';

// "Has this child done anything in Harjutaja today?" for the practice
// reminder: any exercise attempt (passed or not), any game round, vocabulary
// or textbook session, kontrolltöö or chore ticked today counts. Each source is
// a table and the timestamp column written when the child acts; a source whose
// table or column does not exist (yet) is skipped, so this never breaks the
// reminder when a module changes.

const SOURCES: Array<{ table: string; column: string; kind: 'timestamp' | 'date' }> = [
  { table: 'attempts', column: 'completionDate', kind: 'date' },
  { table: 'attempts', column: 'createdAt', kind: 'timestamp' },
  { table: 'korrutusmang_rounds', column: 'playDate', kind: 'date' },
  { table: 'kaardimang_rounds', column: 'startedAt', kind: 'timestamp' },
  { table: 'english_vocab_sessions', column: 'updatedAt', kind: 'timestamp' },
  { table: 'english_unit_test_attempts', column: 'updatedAt', kind: 'timestamp' },
  { table: 'textbook_practice_sessions', column: 'startedAt', kind: 'timestamp' },
  { table: 'textbook_test_sessions', column: 'updatedAt', kind: 'timestamp' },
  { table: 'textbook_lesson_reads', column: 'lastCompletedAt', kind: 'timestamp' },
  { table: 'task_instance_assignments', column: 'completedAt', kind: 'timestamp' }
];

function hasColumn(table: string, column: string) {
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return cols.some((c) => c.name === column) && cols.some((c) => c.name === 'learner');
  } catch {
    return false;
  }
}

export function learnerActiveOn(learner: ChildLearner, date: string): boolean {
  for (const source of SOURCES) {
    if (!hasColumn(source.table, source.column)) continue;
    if (source.kind === 'date') {
      const row = db.prepare(`SELECT 1 FROM ${source.table} WHERE learner = ? AND ${source.column} = ? LIMIT 1`).get(learner, date);
      if (row) return true;
      continue;
    }
    // Stored timestamps may carry any UTC offset: bracket by text, then check
    // the Tallinn day exactly (same approach as src/lib/appDayWindow.ts).
    const rows = db.prepare(`
      SELECT ${source.column} AS at FROM ${source.table}
      WHERE learner = ? AND ${source.column} >= ? AND ${source.column} < ?
      LIMIT 200
    `).all(learner, addAppDays(date, -1), addAppDays(date, 2)) as Array<{ at: string | null }>;
    if (rows.some((r) => r.at && isoToAppDate(r.at) === date)) return true;
  }
  return false;
}
