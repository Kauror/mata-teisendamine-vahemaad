import { beforeAll, describe, expect, it } from 'vitest';
import db from '@/lib/db';
import { describeActivity, learningActivityQuery, queryLearningActivity } from '@/lib/server/learningActivity';
import type { TimelineCursor } from '@/lib/server/timelinePage';
import type { Learner } from '@/lib/tasks';

// Audit 4.12 #28: the per-arm (indexed, limited) learning-activity query must
// return exactly what the old one-big-UNION query returned, for every learner
// filter, page size and cursor. The old query is kept here verbatim as the
// reference.
const OLD_SOURCES_SQL = `
  SELECT s.rowid * 5 + 0 AS id, COALESCE(s.completedAt, s.updatedAt) AS at, 'vocab' AS source, s.learner, s.status, s.mode,
         u.title AS unitTitle, NULL AS courseId, s.unitId, NULL AS lessonId, NULL AS correct, NULL AS total, NULL AS passed, s.stateJson,
         NULL AS points
    FROM english_vocab_sessions s LEFT JOIN english_vocab_units u ON u.id = s.unitId
   WHERE s.attemptId IS NULL
  UNION ALL
  SELECT p.rowid * 5 + 1, COALESCE(p.completedAt, p.updatedAt), 'tbPractice', p.learner, p.status, p.mode,
         NULL, p.courseId, p.unitId, NULL, NULL, NULL, NULL, NULL, NULL
    FROM textbook_practice_sessions p
   WHERE p.learner IN ('kiur', 'kirsi') AND p.status IN ('active', 'completed')
  UNION ALL
  SELECT t.rowid * 5 + 2, t.submittedAt, 'tbTest', t.learner, t.status, NULL,
         NULL, t.courseId, t.unitId, NULL, t.correct, t.total, t.passed, NULL, NULL
    FROM textbook_test_sessions t
   WHERE t.learner IN ('kiur', 'kirsi') AND t.status = 'submitted' AND t.attemptId IS NULL
  UNION ALL
  SELECT r.rowid * 5 + 3, r.lastCompletedAt, 'tbRead', r.learner, NULL, NULL,
         NULL, r.courseId, r.unitId, r.lessonId, NULL, NULL, NULL, NULL, NULL
    FROM textbook_lesson_reads r
   WHERE r.learner IN ('kiur', 'kirsi')
  UNION ALL
  SELECT k.rowid * 5 + 4, COALESCE(k.completedAt, k.updatedAt), 'map', k.learner, k.status, k.level,
         k.viewId, k.setId, NULL, NULL, k.correct, k.total, NULL, NULL,
         CASE WHEN k.competitionId IS NULL THEN NULL
              ELSE (SELECT COALESCE(SUM(pt.points + pt.speedBonus), 0) FROM kaardimang_points pt WHERE pt.roundId = k.id) END
    FROM kaardimang_rounds k
   WHERE k.learner IN ('kiur', 'kirsi') AND (k.status = 'completed' OR (k.status = 'abandoned' AND k.correct > 0))
`;

function oldQuery({ learner, limit, before }: { learner?: Learner | null; limit: number; before?: TimelineCursor | null }) {
  const clauses = ['at IS NOT NULL'];
  const params: Array<string | number> = [];
  if (learner) { clauses.push('learner = ?'); params.push(learner); }
  if (before) { clauses.push('(at < ? OR (at = ? AND id < ?))'); params.push(before.at, before.at, before.id); }
  const rows = db.prepare(`
    SELECT * FROM (${OLD_SOURCES_SQL})
    WHERE ${clauses.join(' AND ')}
    ORDER BY at DESC, id DESC
    ${limit > 0 ? 'LIMIT ?' : ''}
  `).all(...params, ...(limit > 0 ? [limit] : [])) as Parameters<typeof describeActivity>[0][];
  return rows.map(describeActivity);
}

// A small deterministic PRNG so a failure is reproducible.
function rng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function seed() {
  const random = rng(4122026);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  // Few distinct minutes, so many rows share a timestamp and the id tie-break matters.
  const time = () => `2026-11-${String(1 + Math.floor(random() * 3)).padStart(2, '0')}T0${Math.floor(random() * 3)}:00:00.000Z`;
  const maybe = (value: string) => (random() < 0.5 ? value : null);
  db.pragma('foreign_keys = OFF');
  db.prepare(`INSERT INTO english_vocab_units (id, unitNumber, title, published, contentVersion, createdAt, updatedAt)
    VALUES ('u1', 1, 'Food', 1, 1, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')`).run();
  const vocab = db.prepare(`INSERT INTO english_vocab_sessions (id, learner, unitId, scopeKey, mode, status, stateJson, attemptId, startedAt, updatedAt, completedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const practice = db.prepare(`INSERT INTO textbook_practice_sessions (id, learner, courseId, unitId, mode, status, contentVersion, stateJson, objectivesJson, startedAt, updatedAt, completedAt)
    VALUES (?, ?, 'loodusopetus-opik', ?, 'normal', ?, 'v1', '{}', '[]', '2026-10-01T00:00:00.000Z', ?, ?)`);
  const test = db.prepare(`INSERT INTO textbook_test_sessions (id, learner, courseId, unitId, attemptNumber, status, contentVersion, stateJson, objectivesJson, correct, total, passed, attemptId, startedAt, updatedAt, submittedAt)
    VALUES (?, ?, 'loodusopetus-opik', ?, ?, ?, 'v1', '{}', '[]', ?, 20, ?, ?, '2026-10-01T00:00:00.000Z', ?, ?)`);
  const read = db.prepare(`INSERT INTO textbook_lesson_reads (learner, courseId, unitId, lessonId, contentVersion, firstCompletedAt, lastCompletedAt, completions)
    VALUES (?, 'loodusopetus-opik', 'u', ?, 'v1', '2026-10-01T00:00:00.000Z', ?, 1)`);
  db.prepare(`INSERT INTO kaardimang_competitions (id, title, viewsJson, startDate, endDate, rewardsJson, status, createdAt)
    VALUES (1, 'Võistlus', '[]', '2026-11-01', '2026-11-30', '[]', 'active', '2026-11-01T00:00:00.000Z')`).run();
  const round = db.prepare(`INSERT INTO kaardimang_rounds (id, learner, viewId, setId, level, dataVersion, status, stateJson, revision, startActionId,
    correct, firstTryCorrect, total, startedAt, updatedAt, completedAt, competitionId, playDate)
    VALUES (?, ?, 'estonia', NULL, 'explorer', 'v', ?, '{}', 1, ?, ?, 0, 8, '2026-10-01T00:00:00.000Z', ?, ?, ?, '2026-11-01')`);
  const point = db.prepare(`INSERT INTO kaardimang_points (roundId, questionIndex, competitionId, player, targetKey, points, speedBonus, newlyLearned, createdAt)
    VALUES (?, 0, 1, ?, 'country:EST', 2, 1, 0, '2026-11-01T00:00:00.000Z')`);
  for (let i = 0; i < 60; i += 1) {
    const kid = pick(['kiur', 'kirsi'] as const);
    vocab.run(`v${i}`, kid, maybe('u1'), `scope${i}`, pick(['study', 'test', 'practice']), pick(['active', 'completed']),
      JSON.stringify({ words: [{}, {}], rounds: [{ correct: i % 20, total: 20 }] }), random() < 0.2 ? 1 : null, '2026-10-01T00:00:00.000Z', time(), maybe(time()));
    practice.run(`p${i}`, pick(['kiur', 'kirsi', 'preview']), `u${i}`, pick(['active', 'completed', 'abandoned']), time(), maybe(time()));
    const submitted = random() < 0.7;
    test.run(`t${i}`, pick(['kiur', 'kirsi', 'preview']), `u${i}`, i, submitted ? 'submitted' : 'active', i % 20, i % 2, random() < 0.2 ? 1 : null, time(), submitted ? maybe(time()) : null);
    read.run(pick(['kiur', 'kirsi', 'preview']), `lesson${i}`, time());
    const status = pick(['completed', 'abandoned', 'abandoned']);
    const learner = pick(['kiur', 'kirsi', 'preview']);
    round.run(`r${i}`, learner, status, `a${i}`, i % 3, time(), maybe(time()), random() < 0.5 ? 1 : null);
    if (learner !== 'preview') point.run(`r${i}`, learner);
  }
  db.pragma('foreign_keys = ON');
}

beforeAll(() => {
  seed();
});

describe('queryLearningActivity (audit 4.12 #28)', () => {
  it('returns exactly what the old whole-table query returned', () => {
    for (const learner of [null, 'kiur', 'kirsi'] as const) {
      expect(queryLearningActivity({ learner, limit: -1 })).toEqual(oldQuery({ learner, limit: -1 }));
      for (const limit of [1, 2, 3, 7, 25]) {
        expect(queryLearningActivity({ learner, limit })).toEqual(oldQuery({ learner, limit }));
      }
      // Walk the whole timeline page by page, as the history page does.
      for (const pageSize of [1, 4, 9]) {
        let before: TimelineCursor | null = null;
        const walked = [];
        for (;;) {
          const page = queryLearningActivity({ learner, limit: pageSize, before });
          expect(page).toEqual(oldQuery({ learner, limit: pageSize, before }));
          walked.push(...page);
          if (page.length < pageSize) break;
          const last = page.at(-1)!;
          before = { at: last.createdAt, id: last.id };
        }
        expect(walked).toEqual(oldQuery({ learner, limit: -1 }));
      }
    }
    expect(queryLearningActivity({ learner: 'kiur', limit: -1 }).length).toBeGreaterThan(40);
  });

  it('walks each table through its timestamp index instead of sorting every row', () => {
    const indexes = [
      'idx_english_vocab_sessions_activity_at',
      'idx_textbook_practice_activity_at',
      'idx_textbook_test_activity_at',
      'idx_textbook_lesson_reads_activity_at',
      'idx_kaardimang_rounds_activity_at'
    ];
    for (const options of [{ learner: 'kiur' as const, limit: 2 }, { learner: null, limit: 201, before: { at: '2026-11-02T01:00:00.000Z', id: 50 } }]) {
      const { sql, params } = learningActivityQuery(options);
      const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as Array<{ detail: string }>).map((row) => row.detail).join(' | ');
      for (const name of indexes) expect(plan).toContain(`USING INDEX ${name}`);
      // One ordered range per table: an OR in the cursor would split it and sort.
      expect(plan).not.toContain('MULTI-INDEX OR');
    }
  });
});
