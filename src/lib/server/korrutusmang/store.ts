import db from '@/lib/db';
import { isoToAppDate, nowIso } from '@/lib/tasks';
import { gradeRound, KM_START_WORLD } from '@/lib/korrutusmang/rules';
import { findLevel, generateRound, KM_GENERATOR_VERSION } from '@/lib/korrutusmang/worlds';
import type { KmAnswer, KmFinishResponse, KmLearner, KmLevelProgress, KmOverview, KmRoundResult } from '@/lib/korrutusmang/types';

// Korrutusmäng storage: best crowns per level and every finished round. The
// device plays the round from a seed; on finish it sends the seed and the
// answers, and the server re-creates the questions and grades them itself.

export class KorrutusmangError extends Error {}

export const KM_ROUND_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/u;
const MAX_ANSWERS = 60;
const MAX_ANSWER_LENGTH = 24;

export function getKorrutusmangOverview(learner: KmLearner): KmOverview {
  const progress = db.prepare(`
    SELECT levelId, bestCrowns, plays FROM korrutusmang_progress WHERE learner = ? ORDER BY levelId
  `).all(learner) as KmLevelProgress[];
  return { learner, startWorld: KM_START_WORLD[learner], progress };
}

function parseAnswers(value: unknown, questionCount: number): KmAnswer[] {
  if (!Array.isArray(value) || value.length > MAX_ANSWERS) throw new KorrutusmangError('Vastused on vigased.');
  return value.map((item) => {
    const answer = item as Record<string, unknown> | null;
    const questionIndex = answer?.questionIndex;
    const text = answer?.answer;
    if (typeof questionIndex !== 'number' || !Number.isInteger(questionIndex) || questionIndex < 0 || questionIndex >= questionCount) {
      throw new KorrutusmangError('Vastused on vigased.');
    }
    if (typeof text !== 'string' || text.length > MAX_ANSWER_LENGTH) throw new KorrutusmangError('Vastused on vigased.');
    return { questionIndex, answer: text };
  });
}

type StoredRound = { total: number; firstTryCorrect: number; wrong: number; finished: number; crowns: number; levelId: string; learner: string };

function resultOf(row: StoredRound): KmRoundResult {
  return { total: row.total, firstTryCorrect: row.firstTryCorrect, wrong: row.wrong, finished: Boolean(row.finished), crowns: row.crowns as KmRoundResult['crowns'] };
}

function bestCrowns(learner: KmLearner, levelId: string) {
  const row = db.prepare('SELECT bestCrowns FROM korrutusmang_progress WHERE learner = ? AND levelId = ?').get(learner, levelId) as { bestCrowns: number } | undefined;
  return row?.bestCrowns ?? 0;
}

export function finishKorrutusmangRound(learner: KmLearner, body: Record<string, unknown>, now = nowIso()): KmFinishResponse {
  const clientRoundId = body.clientRoundId;
  if (typeof clientRoundId !== 'string' || !KM_ROUND_ID_PATTERN.test(clientRoundId)) throw new KorrutusmangError('Vooru tunnus puudub.');
  const levelId = typeof body.levelId === 'string' ? body.levelId : '';
  const level = findLevel(levelId);
  if (!level) throw new KorrutusmangError('Sellist taset ei ole.');
  const seed = body.seed;
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new KorrutusmangError('Vooru seeme on vigane.');
  const startedAt = typeof body.startedAt === 'string' && body.startedAt.length <= 40 ? body.startedAt : null;

  const existing = db.prepare(`
    SELECT total, firstTryCorrect, wrong, finished, crowns, levelId, learner FROM korrutusmang_rounds WHERE clientRoundId = ?
  `).get(clientRoundId) as StoredRound | undefined;
  if (existing) {
    if (existing.learner !== learner || existing.levelId !== levelId) throw new KorrutusmangError('See voor on juba salvestatud.');
    return { result: resultOf(existing), bestCrowns: bestCrowns(learner, levelId), overview: getKorrutusmangOverview(learner) };
  }

  const questions = generateRound(levelId, seed);
  const answers = parseAnswers(body.answers, questions.length);
  const result = gradeRound(questions, answers);
  const playDate = isoToAppDate(now) ?? now.slice(0, 10);

  db.transaction(() => {
    db.prepare(`
      INSERT INTO korrutusmang_rounds (clientRoundId, learner, levelId, seed, generatorVersion, startedAt, completedAt, playDate,
        total, firstTryCorrect, wrong, finished, crowns, answersJson)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(clientRoundId, learner, levelId, seed, KM_GENERATOR_VERSION, startedAt, now, playDate,
      result.total, result.firstTryCorrect, result.wrong, result.finished ? 1 : 0, result.crowns, JSON.stringify(answers));
    db.prepare(`
      INSERT INTO korrutusmang_progress (learner, levelId, bestCrowns, plays, updatedAt) VALUES (?, ?, ?, 1, ?)
      ON CONFLICT (learner, levelId) DO UPDATE SET
        bestCrowns = MAX(bestCrowns, excluded.bestCrowns), plays = plays + 1, updatedAt = excluded.updatedAt
    `).run(learner, levelId, result.crowns, now);
  })();

  return { result, bestCrowns: bestCrowns(learner, levelId), overview: getKorrutusmangOverview(learner) };
}
