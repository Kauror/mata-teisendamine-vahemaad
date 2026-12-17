import { randomUUID } from 'node:crypto';
import db from '@/lib/db';
import { todayDateString } from '@/lib/appDate';
import { hasActiveLearningExercise } from '@/lib/learningExercises';
import { CHILD_PROFILES } from '@/lib/profiles';
import { insertServerSettledAttempt } from '@/lib/server/attempts/attemptRow';
import { isoToAppDate, nowIso } from '@/lib/tasks';
import { KORRUTUSMANG_EXERCISE_ID } from '@/lib/korrutusmang/exercise';
import { crystalsForRound, KM_DUEL_CRYSTALS, rankFor, xpForRound } from '@/lib/korrutusmang/game';
import { gradeRound, KM_START_WORLD } from '@/lib/korrutusmang/rules';
import { duelWorldFor, findLevel, generateDuel, generateRound, isKmGeneratorVersion, KM_DUEL_GENERATOR_VERSION, KM_DUEL_QUESTIONS, KM_GENERATOR_VERSION_C, reviewSlots, type KmGeneratorVersion } from '@/lib/korrutusmang/worlds';
import type { KmAnswer, KmDuelResponse, KmDuelView, KmFact, KmFinishResponse, KmGain, KmLearner, KmLevelProgress, KmOverview, KmQuestion, KmRoundResult } from '@/lib/korrutusmang/types';
import {
  badges, companionOf, crystalsOf, factLevels, getSettings, givePrize, highestOpenWorld, levelOpenFor, otherLearner, ownedCompanions,
  playerCard, recordFacts, reviewFor, roundSeconds, speedSecondsFor, totalXp, weekView
} from '@/lib/server/korrutusmang/game';

// Korrutusmäng storage: best crowns per level, every finished round and every
// duel. The device plays a round from a seed; on finish it sends the seed and
// the answers, and the server re-creates the questions and grades them itself.
// Each round is also a normal Harjutaja attempt, so stars follow the usual
// exercise rules (and are held back while the parent has the game hidden).

export class KorrutusmangError extends Error {}

export const KM_ROUND_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/u;
const DUEL_ID_PATTERN = /^[a-f0-9-]{36}$/u;
const MAX_ANSWERS = 60;
const MAX_ANSWER_LENGTH = 24;
const MAX_MS = 15 * 60 * 1000;
// An unanswered challenge fades after three days.
const DUEL_DAYS = 3;
const KM_RUNNER_VERSION = 'korrutusmang-v1';

/* ------------------------------------------------------------- overview */

function progressOf(learner: KmLearner): KmLevelProgress[] {
  return db.prepare('SELECT levelId, bestCrowns, plays FROM korrutusmang_progress WHERE learner = ? ORDER BY levelId').all(learner) as KmLevelProgress[];
}

export function getKorrutusmangOverview(learner: KmLearner, today = todayDateString()): KmOverview {
  expireDuels();
  return {
    learner,
    startWorld: KM_START_WORLD[learner],
    progress: progressOf(learner),
    rank: rankFor(totalXp(learner)),
    crystals: crystalsOf(learner),
    companion: companionOf(learner),
    owned: ownedCompanions(learner),
    badges: badges(learner),
    facts: factLevels(learner),
    review: reviewFor(learner),
    speedSeconds: speedSecondsFor(learner),
    duelWorld: duelWorldFor(highestOpenWorld(learner)),
    rival: playerCard(otherLearner(learner)),
    week: weekView(today),
    duels: duelsFor(learner)
  };
}

/* ---------------------------------------------------------------- input */

function parseAnswers(value: unknown, questionCount: number): KmAnswer[] {
  if (!Array.isArray(value) || value.length > MAX_ANSWERS) throw new KorrutusmangError('Vastused on vigased.');
  return value.map((item) => {
    const answer = item as Record<string, unknown> | null;
    const questionIndex = answer?.questionIndex;
    const text = answer?.answer;
    const ms = answer?.ms;
    if (typeof questionIndex !== 'number' || !Number.isInteger(questionIndex) || questionIndex < 0 || questionIndex >= questionCount) {
      throw new KorrutusmangError('Vastused on vigased.');
    }
    if (typeof text !== 'string' || text.length > MAX_ANSWER_LENGTH) throw new KorrutusmangError('Vastused on vigased.');
    if (ms !== undefined && (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0 || ms > MAX_MS)) throw new KorrutusmangError('Vastused on vigased.');
    return typeof ms === 'number' ? { questionIndex, answer: text, ms: Math.round(ms) } : { questionIndex, answer: text };
  });
}

function parseReview(value: unknown, slots: number): KmFact[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > slots) throw new KorrutusmangError('Kordamise tehted on vigased.');
  return value.map((item) => {
    const fact = item as Record<string, unknown> | null;
    const { a, b, op } = fact ?? {};
    const valid = typeof a === 'number' && typeof b === 'number' && Number.isInteger(a) && Number.isInteger(b)
      && (op === 'mul' ? a >= 0 && a <= 10 && b >= 0 && b <= 10 : op === 'div' && b >= 1 && b <= 10 && a >= 0 && a <= 100 && a % b === 0);
    if (!valid) throw new KorrutusmangError('Kordamise tehted on vigased.');
    return { a, b, op } as KmFact;
  });
}

function roundIdOf(body: Record<string, unknown>): string {
  const clientRoundId = body.clientRoundId;
  if (typeof clientRoundId !== 'string' || !KM_ROUND_ID_PATTERN.test(clientRoundId)) throw new KorrutusmangError('Vooru tunnus puudub.');
  return clientRoundId;
}

function seedOf(body: Record<string, unknown>): number {
  const seed = body.seed;
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new KorrutusmangError('Vooru seeme on vigane.');
  return seed;
}

// A round from an app older than km-2026-12-d carries no version: it was made
// with km-2026-12-c.
function generatorVersionOf(body: Record<string, unknown>): KmGeneratorVersion {
  if (body.generatorVersion === undefined) return KM_GENERATOR_VERSION_C;
  if (!isKmGeneratorVersion(body.generatorVersion)) throw new KorrutusmangError('Mängu versioon on vigane. Laadi leht uuesti.');
  return body.generatorVersion;
}

const startedAtOf = (body: Record<string, unknown>) => (typeof body.startedAt === 'string' && body.startedAt.length <= 40 ? body.startedAt : null);

/* ------------------------------------------------------------ the attempt */

// The Harjutaja attempt behind a round: history shows every question with the
// child's first answer and the explanation; stars follow the exercise rules.
function recordAttempt(learner: KmLearner, clientRoundId: string, title: string, questions: KmQuestion[], answers: KmAnswer[], score: number, seconds: number, startedAt: string | null, now: string, playDate: string, seed: number, generatorVersion: string): number {
  const first = new Map<number, string>();
  for (const answer of answers) if (!first.has(answer.questionIndex)) first.set(answer.questionIndex, answer.answer);
  const history = questions.map((question, index) => ({
    id: question.id,
    question: `${title}: ${question.prompt}`,
    userAnswer: first.get(index) ?? '',
    correctAnswerText: question.answer,
    isCorrect: first.get(index) === question.answer,
    kind: 'text',
    explanation: `${question.explanation.how} ${question.explanation.why}`
  }));
  return insertServerSettledAttempt({
    learner,
    createdAt: now,
    completionDate: playDate,
    category: 'Korrutusmäng',
    subject: 'matemaatika',
    topic: 'korrutusmang',
    exerciseId: KORRUTUSMANG_EXERCISE_ID,
    clientAttemptId: `korrutusmang:${clientRoundId}`,
    questionCount: questions.length,
    score,
    elapsedSeconds: seconds,
    questionsJson: JSON.stringify(history),
    startedAt,
    generatorVersion,
    runnerId: 'korrutusmang',
    runnerVersion: KM_RUNNER_VERSION,
    runnerSeed: String(seed),
    permitted: hasActiveLearningExercise(learner, KORRUTUSMANG_EXERCISE_ID)
  });
}

/* ---------------------------------------------------------------- rounds */

type StoredRound = { total: number; firstTryCorrect: number; wrong: number; finished: number; crowns: number; levelId: string; learner: string; xp: number; crystals: number };

function resultOf(row: StoredRound): KmRoundResult {
  return { total: row.total, firstTryCorrect: row.firstTryCorrect, wrong: row.wrong, finished: Boolean(row.finished), crowns: row.crowns as KmRoundResult['crowns'] };
}

function bestCrowns(learner: KmLearner, levelId: string) {
  const row = db.prepare('SELECT bestCrowns FROM korrutusmang_progress WHERE learner = ? AND levelId = ?').get(learner, levelId) as { bestCrowns: number } | undefined;
  return row?.bestCrowns ?? 0;
}

const NO_GAIN: KmGain = { xp: 0, crystals: 0, learnt: 0, fast: 0, prizeStars: 0, rankUp: false };

export function finishKorrutusmangRound(learner: KmLearner, body: Record<string, unknown>, now = nowIso()): KmFinishResponse {
  const clientRoundId = roundIdOf(body);
  const levelId = typeof body.levelId === 'string' ? body.levelId : '';
  const level = findLevel(levelId);
  if (!level) throw new KorrutusmangError('Sellist taset ei ole.');
  const seed = seedOf(body);
  const startedAt = startedAtOf(body);

  const existing = db.prepare(`
    SELECT total, firstTryCorrect, wrong, finished, crowns, levelId, learner, xp, crystals FROM korrutusmang_rounds WHERE clientRoundId = ?
  `).get(clientRoundId) as StoredRound | undefined;
  if (existing) {
    if (existing.learner !== learner || existing.levelId !== levelId) throw new KorrutusmangError('See voor on juba salvestatud.');
    return { result: resultOf(existing), bestCrowns: bestCrowns(learner, levelId), gain: { ...NO_GAIN, xp: existing.xp, crystals: existing.crystals }, overview: getKorrutusmangOverview(learner) };
  }
  if (!levelOpenFor(learner, levelId)) throw new KorrutusmangError('See tase on veel lukus.');

  const review = parseReview(body.review, reviewSlots(level));
  const generatorVersion = generatorVersionOf(body);
  const questions = generateRound(levelId, seed, review, generatorVersion);
  const answers = parseAnswers(body.answers, questions.length);
  const result = gradeRound(questions, answers);
  const playDate = isoToAppDate(now) ?? now.slice(0, 10);

  const seconds = roundSeconds(startedAt, now, answers.length);
  const xpBefore = totalXp(learner);
  const bestBefore = bestCrowns(learner, levelId);
  const firstBossWin = level.kind === 'boss' && result.crowns > 0 && bestBefore === 0;
  // Only crowns above the level's best count for the weekly challenge.
  const newCrowns = Math.max(0, result.crowns - bestBefore);
  const xp = xpForRound(result);
  const crystals = crystalsForRound(result, firstBossWin);
  let gain: KmGain = NO_GAIN;

  db.transaction(() => {
    const attemptId = answers.length
      ? recordAttempt(learner, clientRoundId, level.title, questions, answers, result.firstTryCorrect, seconds, startedAt, now, playDate, seed, generatorVersion)
      : null;
    db.prepare(`
      INSERT INTO korrutusmang_rounds (clientRoundId, learner, levelId, seed, generatorVersion, startedAt, completedAt, playDate,
        total, firstTryCorrect, wrong, finished, crowns, newCrowns, answersJson, elapsedSeconds, xp, crystals, attemptId)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(clientRoundId, learner, levelId, seed, generatorVersion, startedAt, now, playDate,
      result.total, result.firstTryCorrect, result.wrong, result.finished ? 1 : 0, result.crowns, newCrowns, JSON.stringify({ answers, review }),
      seconds, xp, crystals, attemptId);
    db.prepare(`
      INSERT INTO korrutusmang_progress (learner, levelId, bestCrowns, plays, updatedAt) VALUES (?, ?, ?, 1, ?)
      ON CONFLICT (learner, levelId) DO UPDATE SET
        bestCrowns = MAX(bestCrowns, excluded.bestCrowns), plays = plays + 1, updatedAt = excluded.updatedAt
    `).run(learner, levelId, result.crowns, now);
    const facts = recordFacts(learner, questions, answers, playDate, now);
    const prizeStars = firstBossWin && hasActiveLearningExercise(learner, KORRUTUSMANG_EXERCISE_ID)
      ? givePrize(learner, 'boss', levelId, getSettings().bossPrizeStars, `Korrutusmäng: valvur „${level.title}“ alistatud`, now, { levelId })
      : 0;
    gain = { xp, crystals, learnt: facts.learnt, fast: facts.fast, prizeStars, rankUp: rankFor(xpBefore + xp).level > rankFor(xpBefore).level };
  }).immediate();

  return { result, bestCrowns: bestCrowns(learner, levelId), gain, overview: getKorrutusmangOverview(learner) };
}

/* ----------------------------------------------------------------- duels */

type DuelRow = {
  id: string; challenger: KmLearner; opponent: KmLearner; seed: number; status: KmDuelView['status']; createdAt: string; finishedAt: string | null;
  challengerWorld: number; challengerScore: number; challengerSeconds: number; challengerTimelineJson: string;
  opponentWorld: number | null; opponentScore: number | null; opponentSeconds: number | null; winner: string | null;
};

function duelView(row: DuelRow): KmDuelView {
  return {
    id: row.id,
    challenger: row.challenger,
    opponent: row.opponent,
    status: row.status,
    createdAt: row.createdAt,
    seed: row.seed,
    challengerScore: row.challengerScore,
    challengerSeconds: row.challengerSeconds,
    ghost: JSON.parse(row.challengerTimelineJson) as KmDuelView['ghost'],
    opponentScore: row.opponentScore,
    opponentSeconds: row.opponentSeconds,
    winner: row.winner as KmDuelView['winner']
  };
}

export function expireDuels(now = nowIso()) {
  const cutoff = new Date(Date.parse(now) - DUEL_DAYS * 86400000).toISOString();
  db.prepare("UPDATE korrutusmang_duels SET status = 'expired', finishedAt = ? WHERE status = 'open' AND createdAt < ?").run(now, cutoff);
}

function duelsFor(learner: KmLearner): KmOverview['duels'] {
  const incoming = db.prepare("SELECT * FROM korrutusmang_duels WHERE status = 'open' AND opponent = ? ORDER BY createdAt LIMIT 1").get(learner) as DuelRow | undefined;
  const outgoing = db.prepare("SELECT * FROM korrutusmang_duels WHERE status = 'open' AND challenger = ? ORDER BY createdAt LIMIT 1").get(learner) as DuelRow | undefined;
  const recent = db.prepare("SELECT * FROM korrutusmang_duels WHERE status = 'done' AND (challenger = ? OR opponent = ?) ORDER BY finishedAt DESC LIMIT 5").all(learner, learner) as DuelRow[];
  return { incoming: incoming ? duelView(incoming) : null, outgoing: outgoing ? duelView(outgoing) : null, recent: recent.map(duelView) };
}

// A duel round is every question once, in order; no hearts, no repeats.
function gradeDuel(questions: KmQuestion[], answers: KmAnswer[]) {
  const seen = new Set<number>();
  const timeline: KmDuelView['ghost'] = [];
  let at = 0;
  for (const answer of answers) {
    if (seen.has(answer.questionIndex)) throw new KorrutusmangError('Duelli vastused on vigased.');
    seen.add(answer.questionIndex);
    at += (answer.ms ?? 4000) / 1000;
    timeline.push({ at: Math.round(at * 10) / 10, correct: answer.answer === questions[answer.questionIndex].answer });
  }
  const score = timeline.filter((item) => item.correct).length;
  return { score, seconds: Math.max(1, Math.round(at)), timeline };
}

function worldOf(body: Record<string, unknown>, learner: KmLearner): number {
  const world = body.world;
  if (typeof world !== 'number' || !Number.isInteger(world) || world < 1 || world > duelWorldFor(highestOpenWorld(learner))) throw new KorrutusmangError('Duelli maailm on vigane.');
  return world;
}

// The winner has more right answers; on equal answers the quicker one wins,
// and within three seconds it is a draw.
function duelWinner(row: DuelRow, score: number, seconds: number): KmLearner | 'draw' {
  if (score !== row.challengerScore) return score > row.challengerScore ? row.opponent : row.challenger;
  if (Math.abs(seconds - row.challengerSeconds) <= 3) return 'draw';
  return seconds < row.challengerSeconds ? row.opponent : row.challenger;
}

function insertDuelRound(learner: KmLearner, clientRoundId: string, duelId: string, seed: number, startedAt: string | null, now: string, playDate: string, questions: KmQuestion[], answers: KmAnswer[], score: number, crystals: number) {
  const seconds = roundSeconds(startedAt, now, answers.length);
  const attemptId = answers.length
    ? recordAttempt(learner, clientRoundId, 'Duell', questions, answers, score, seconds, startedAt, now, playDate, seed, KM_DUEL_GENERATOR_VERSION)
    : null;
  const xp = xpForRound({ firstTryCorrect: score, crowns: 0 });
  db.prepare(`
    INSERT INTO korrutusmang_rounds (clientRoundId, learner, levelId, seed, generatorVersion, startedAt, completedAt, playDate,
      total, firstTryCorrect, wrong, finished, crowns, answersJson, elapsedSeconds, xp, crystals, attemptId, duelId)
    VALUES (?, ?, 'duel', ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?)
  `).run(clientRoundId, learner, seed, KM_DUEL_GENERATOR_VERSION, startedAt, now, playDate, questions.length, score, answers.length - score,
    JSON.stringify({ answers }), seconds, xp, crystals, attemptId, duelId);
  return xp;
}

export function playKorrutusmangDuel(learner: KmLearner, body: Record<string, unknown>, now = nowIso()): KmDuelResponse {
  expireDuels(now);
  const clientRoundId = roundIdOf(body);
  const seed = seedOf(body);
  const startedAt = startedAtOf(body);
  const playDate = isoToAppDate(now) ?? now.slice(0, 10);

  const replay = db.prepare("SELECT duelId, xp, crystals FROM korrutusmang_rounds WHERE clientRoundId = ? AND learner = ? AND levelId = 'duel'").get(clientRoundId, learner) as { duelId: string; xp: number; crystals: number } | undefined;
  if (replay) {
    const row = db.prepare('SELECT * FROM korrutusmang_duels WHERE id = ?').get(replay.duelId) as DuelRow;
    return { duel: duelView(row), gain: { ...NO_GAIN, xp: replay.xp, crystals: replay.crystals }, overview: getKorrutusmangOverview(learner) };
  }
  const world = worldOf(body, learner);
  const questions = generateDuel(seed, world);
  const answers = parseAnswers(body.answers, KM_DUEL_QUESTIONS);
  const graded = gradeDuel(questions, answers);
  const xpBefore = totalXp(learner);
  let duelId = '';
  let gain: KmGain = NO_GAIN;

  if (body.action === 'start') {
    const opponent = otherLearner(learner);
    if (db.prepare("SELECT 1 FROM korrutusmang_duels WHERE status = 'open' AND challenger = ?").get(learner)) {
      throw new KorrutusmangError(`Sinu eelmine kutse ootab veel ${CHILD_PROFILES[opponent].genitive} vastust.`);
    }
    duelId = randomUUID();
    db.transaction(() => {
      if (db.prepare("SELECT 1 FROM korrutusmang_duels WHERE status = 'open' AND challenger = ?").get(learner)) {
        throw new KorrutusmangError(`Sinu eelmine kutse ootab veel ${CHILD_PROFILES[opponent].genitive} vastust.`);
      }
      db.prepare(`
        INSERT INTO korrutusmang_duels (id, challenger, opponent, seed, status, createdAt, challengerWorld, challengerScore, challengerSeconds, challengerTimelineJson)
        VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)
      `).run(duelId, learner, opponent, seed, now, world, graded.score, graded.seconds, JSON.stringify(graded.timeline));
      const xp = insertDuelRound(learner, clientRoundId, duelId, seed, startedAt, now, playDate, questions, answers, graded.score, 0);
      const facts = recordFacts(learner, questions, answers, playDate, now);
      gain = { ...NO_GAIN, xp, learnt: facts.learnt, fast: facts.fast, rankUp: rankFor(xpBefore + xp).level > rankFor(xpBefore).level };
    }).immediate();
  } else if (body.action === 'answer') {
    duelId = typeof body.duelId === 'string' && DUEL_ID_PATTERN.test(body.duelId) ? body.duelId : '';
    const row = db.prepare('SELECT * FROM korrutusmang_duels WHERE id = ?').get(duelId) as DuelRow | undefined;
    if (!row || row.opponent !== learner) throw new KorrutusmangError('Sellist duelli ei ole.');
    if (row.status !== 'open') throw new KorrutusmangError('See duell on juba läbi.');
    if (row.seed !== seed) throw new KorrutusmangError('Duelli seeme on vigane.');
    const winner = duelWinner(row, graded.score, graded.seconds);
    const mine = winner === 'draw' ? KM_DUEL_CRYSTALS.draw : winner === learner ? KM_DUEL_CRYSTALS.win : KM_DUEL_CRYSTALS.loss;
    const theirs = winner === 'draw' ? KM_DUEL_CRYSTALS.draw : winner === row.challenger ? KM_DUEL_CRYSTALS.win : KM_DUEL_CRYSTALS.loss;
    db.transaction(() => {
      // Checked again inside the transaction: two answers sent at once (a
      // double tap, or a retry racing the first send) must finish it once.
      const finished = db.prepare(`
        UPDATE korrutusmang_duels SET status = 'done', finishedAt = ?, opponentWorld = ?, opponentScore = ?, opponentSeconds = ?, opponentTimelineJson = ?, winner = ?
        WHERE id = ? AND status = 'open'
      `).run(now, world, graded.score, graded.seconds, JSON.stringify(graded.timeline), winner, duelId);
      if (finished.changes !== 1) throw new KorrutusmangError('See duell on juba läbi.');
      const xp = insertDuelRound(learner, clientRoundId, duelId, seed, startedAt, now, playDate, questions, answers, graded.score, mine);
      // The challenger's crystals land on their own duel round.
      db.prepare("UPDATE korrutusmang_rounds SET crystals = ? WHERE duelId = ? AND learner = ? AND levelId = 'duel'").run(theirs, duelId, row.challenger);
      const facts = recordFacts(learner, questions, answers, playDate, now);
      gain = { ...NO_GAIN, xp, crystals: mine, learnt: facts.learnt, fast: facts.fast, rankUp: rankFor(xpBefore + xp).level > rankFor(xpBefore).level };
    }).immediate();
  } else {
    throw new KorrutusmangError('Tundmatu tegevus.');
  }
  const row = db.prepare('SELECT * FROM korrutusmang_duels WHERE id = ?').get(duelId) as DuelRow;
  return { duel: duelView(row), gain, overview: getKorrutusmangOverview(learner) };
}
