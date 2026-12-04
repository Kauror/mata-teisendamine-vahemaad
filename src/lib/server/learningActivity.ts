import { getUnit as getTextbookUnit } from '@/content/textbook/registry';
import { kaardimangViewTitle, LEVELS } from '@/content/kaardimang/regions';
import db from '@/lib/db';
import type { TimelineCursor } from '@/lib/server/timelinePage';
import type { Learner } from '@/lib/tasks';

// Kaur (20.10): English and Loodusõpetus work that is not a passed test left
// no trace outside its own page, because only a passed test writes an
// `attempts` row (the one that gives stars and counts as today's card). This
// is the rest of that work as a read-only, star-free timeline for the history
// and the home card: vocabulary study/practice sessions and failed tests,
// textbook practice, tests that did not count, and lessons read. Nothing here
// touches attempts, stars or today's cards.
//
// Kaur (04.11): Kaardimäng rounds (the map game) are here too. A round never
// writes an attempt (its stars come only from a finished competition's prize),
// so before this a child's map games left no trace in the history at all.

export type LearningActivityKind = 'study' | 'practice' | 'test' | 'reading' | 'map';
export type LearningActivity = {
  // Unique across sources: the source row's rowid × 5 + the source number.
  id: number;
  createdAt: string;
  learner: Learner;
  subject: 'inglise-keel' | 'loodusopetus' | 'kaardimang';
  kind: LearningActivityKind;
  title: string;
  detail: string;
};

type SourceRow = {
  id: number;
  at: string;
  source: 'vocab' | 'tbPractice' | 'tbTest' | 'tbRead' | 'map';
  learner: Learner;
  status: string | null;
  mode: string | null;
  unitTitle: string | null;
  courseId: string | null;
  unitId: string | null;
  lessonId: string | null;
  correct: number | null;
  total: number | null;
  passed: number | null;
  stateJson: string | null;
  points: number | null;
};

// Every source, each arm with its own timestamp (`at`) and rowid. A vocabulary
// session that produced an attempt (a passed test) and a textbook test with an
// attempt are left out: those are already in /api/history with their stars.
//
// Audit 4.12 #28: this used to be one UNION ALL of all five tables, filtered,
// sorted and limited only on the outside, so the home page's "Viimati" (one
// row) read every row of every table, including each vocabulary session's
// whole stateJson. Now every arm applies the learner and cursor filters and
// its own ORDER BY … LIMIT, and walks the matching `at` index (migration 22)
// newest first, so a page of n rows reads about n rows per table. Within one
// arm `id` is rowid × 5 + k, so ordering by rowid is ordering by id.
type Arm = { alias: string; at: string; rowid: string; k: number; sql: string };
const ARMS: Arm[] = [
  {
    alias: 's', at: 'COALESCE(s.completedAt, s.updatedAt)', rowid: 's.rowid', k: 0,
    sql: `SELECT s.rowid * 5 + 0 AS id, COALESCE(s.completedAt, s.updatedAt) AS at, 'vocab' AS source, s.learner, s.status, s.mode,
         u.title AS unitTitle, NULL AS courseId, s.unitId, NULL AS lessonId, NULL AS correct, NULL AS total, NULL AS passed, s.stateJson,
         NULL AS points
    FROM english_vocab_sessions s INDEXED BY idx_english_vocab_sessions_activity_at LEFT JOIN english_vocab_units u ON u.id = s.unitId
   WHERE s.attemptId IS NULL`
  },
  {
    alias: 'p', at: 'COALESCE(p.completedAt, p.updatedAt)', rowid: 'p.rowid', k: 1,
    sql: `SELECT p.rowid * 5 + 1 AS id, COALESCE(p.completedAt, p.updatedAt) AS at, 'tbPractice' AS source, p.learner, p.status, p.mode,
         NULL AS unitTitle, p.courseId, p.unitId, NULL AS lessonId, NULL AS correct, NULL AS total, NULL AS passed, NULL AS stateJson, NULL AS points
    FROM textbook_practice_sessions p INDEXED BY idx_textbook_practice_activity_at
   WHERE p.learner IN ('kiur', 'kirsi') AND p.status IN ('active', 'completed')`
  },
  {
    alias: 't', at: 't.submittedAt', rowid: 't.rowid', k: 2,
    sql: `SELECT t.rowid * 5 + 2 AS id, t.submittedAt AS at, 'tbTest' AS source, t.learner, t.status, NULL AS mode,
         NULL AS unitTitle, t.courseId, t.unitId, NULL AS lessonId, t.correct, t.total, t.passed, NULL AS stateJson, NULL AS points
    FROM textbook_test_sessions t INDEXED BY idx_textbook_test_activity_at
   WHERE t.learner IN ('kiur', 'kirsi') AND t.status = 'submitted' AND t.attemptId IS NULL`
  },
  {
    alias: 'r', at: 'r.lastCompletedAt', rowid: 'r.rowid', k: 3,
    sql: `SELECT r.rowid * 5 + 3 AS id, r.lastCompletedAt AS at, 'tbRead' AS source, r.learner, NULL AS status, NULL AS mode,
         NULL AS unitTitle, r.courseId, r.unitId, r.lessonId, NULL AS correct, NULL AS total, NULL AS passed, NULL AS stateJson, NULL AS points
    FROM textbook_lesson_reads r INDEXED BY idx_textbook_lesson_reads_activity_at
   WHERE r.learner IN ('kiur', 'kirsi')`
  },
  // Kaardimäng: finished rounds, and rounds left unfinished after at least one
  // right answer (starting a new round abandons the open one). Map view in
  // unitTitle, learning set in courseId, level in mode. The parent preview and
  // the parents' own competition rounds are not a child's history.
  {
    alias: 'k', at: 'COALESCE(k.completedAt, k.updatedAt)', rowid: 'k.rowid', k: 4,
    sql: `SELECT k.rowid * 5 + 4 AS id, COALESCE(k.completedAt, k.updatedAt) AS at, 'map' AS source, k.learner, k.status, k.level AS mode,
         k.viewId AS unitTitle, k.setId AS courseId, NULL AS unitId, NULL AS lessonId, k.correct, k.total, NULL AS passed, NULL AS stateJson,
         CASE WHEN k.competitionId IS NULL THEN NULL
              ELSE (SELECT COALESCE(SUM(pt.points + pt.speedBonus), 0) FROM kaardimang_points pt WHERE pt.roundId = k.id) END AS points
    FROM kaardimang_rounds k INDEXED BY idx_kaardimang_rounds_activity_at
   WHERE k.learner IN ('kiur', 'kirsi') AND (k.status = 'completed' OR (k.status = 'abandoned' AND k.correct > 0))`
  }
];


function vocabDetail(row: SourceRow): { kind: LearningActivityKind; detail: string } {
  let state: { words?: unknown[]; rounds?: Array<{ correct: number; total: number }> } = {};
  try { state = JSON.parse(row.stateJson ?? '{}') as typeof state; } catch { /* keep the bare row */ }
  const unfinished = row.status !== 'completed';
  const words = Array.isArray(state.words) ? state.words.length : 0;
  const wordsText = words > 0 ? `${words} sõna` : '';
  if (row.mode === 'test') {
    const last = state.rounds?.at(-1);
    const score = last ? `${last.correct}/${last.total}` : '';
    return { kind: 'test', detail: [score, unfinished ? 'pooleli' : 'test ei läinud läbi'].filter(Boolean).join(' · ') };
  }
  const kind = row.mode === 'study' ? 'study' : 'practice';
  return { kind, detail: [wordsText, unfinished ? 'pooleli' : ''].filter(Boolean).join(' · ') };
}

function pointWord(count: number) {
  return count === 1 ? 'punkt' : 'punkti';
}

function mapActivity(row: SourceRow, base: Pick<LearningActivity, 'id' | 'createdAt' | 'learner'>): LearningActivity {
  const level = LEVELS.find((item) => item.id === row.mode)?.nameEt ?? '';
  const score = row.correct !== null && row.total !== null ? `${row.correct}/${row.total}` : '';
  const points = row.points !== null ? `${row.points} ${pointWord(row.points)} võistlusel` : '';
  const unfinished = row.status === 'completed' ? '' : 'pooleli';
  return {
    ...base,
    subject: 'kaardimang',
    kind: 'map',
    title: kaardimangViewTitle(row.unitTitle ?? '', row.courseId),
    detail: [score, level, points, unfinished].filter(Boolean).join(' · ')
  };
}

export function describeActivity(row: SourceRow): LearningActivity {
  const base = { id: row.id, createdAt: row.at, learner: row.learner };
  if (row.source === 'map') return mapActivity(row, base);
  if (row.source === 'vocab') {
    const { kind, detail } = vocabDetail(row);
    const what = kind === 'study' ? 'õppimine' : kind === 'test' ? 'test' : 'harjutamine';
    const unit = row.unitTitle ? `${row.unitTitle} · ` : '';
    return { ...base, subject: 'inglise-keel', kind, title: `${unit}sõnavara ${what}`, detail };
  }
  const unit = row.courseId && row.unitId ? getTextbookUnit(row.courseId, row.unitId) : null;
  const unitTitle = unit?.title ?? 'Õppetükk';
  if (row.source === 'tbRead') {
    const lesson = unit?.lessons.find((item) => item.id === row.lessonId);
    return { ...base, subject: 'loodusopetus', kind: 'reading', title: `Loetud: ${lesson?.title ?? unitTitle}`, detail: lesson ? unitTitle : '' };
  }
  if (row.source === 'tbPractice') {
    return { ...base, subject: 'loodusopetus', kind: 'practice', title: `${unitTitle} · harjutamine`, detail: row.status === 'completed' ? '' : 'pooleli' };
  }
  const score = row.correct !== null && row.total !== null ? `${row.correct}/${row.total}` : '';
  // A passed test without an attempt is a second pass of the unit on a day it already counted.
  const note = row.passed ? 'läbitud, täna juba arvestatud' : 'test ei läinud läbi';
  return { ...base, subject: 'loodusopetus', kind: 'test', title: `${unitTitle} · test`, detail: [score, note].filter(Boolean).join(' · ') };
}

// The SQL and parameters for one page (exported for the query-plan test).
export function learningActivityQuery({ learner, limit, before }: { learner?: Learner | null; limit: number; before?: TimelineCursor | null }) {
  const params: Array<string | number> = [];
  const arms = ARMS.map((arm) => {
    const clauses = [`${arm.at} IS NOT NULL`];
    if (learner) { clauses.push(`${arm.alias}.learner = ?`); params.push(learner); }
    if (before) {
      // (at, id) < cursor, written with a plain `at <= ?` range so the index
      // seek stays one ordered range (an OR splits it and forces a sort).
      clauses.push(`${arm.at} <= ? AND (${arm.at} < ? OR ${arm.rowid} * 5 + ${arm.k} < ?)`);
      params.push(before.at, before.at, before.id);
    }
    if (limit > 0) params.push(limit);
    return `SELECT * FROM (${arm.sql} AND ${clauses.join(' AND ')}
   ORDER BY ${arm.at} DESC, ${arm.rowid} DESC${limit > 0 ? ' LIMIT ?' : ''})`;
  });
  if (limit > 0) params.push(limit);
  return {
    sql: `${arms.join(' UNION ALL ')} ORDER BY at DESC, id DESC${limit > 0 ? ' LIMIT ?' : ''}`,
    params
  };
}

// Newest first; `limit` < 1 returns every row (the unpaged legacy form).
export function queryLearningActivity(options: { learner?: Learner | null; limit: number; before?: TimelineCursor | null }): LearningActivity[] {
  const { sql, params } = learningActivityQuery(options);
  return (db.prepare(sql).all(...params) as SourceRow[]).map(describeActivity);
}
