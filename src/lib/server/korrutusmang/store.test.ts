import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import db from '@/lib/db';
import { syncLearningExerciseCatalog, updateChildLearningExerciseStatus } from '@/lib/learningExercises';
import { KORRUTUSMANG_EXERCISE_ID } from '@/lib/korrutusmang/exercise';
import { generateDuel, generateRound, KM_WORLDS } from '@/lib/korrutusmang/worlds';
import type { KmAnswer, KmLearner } from '@/lib/korrutusmang/types';
import { chooseCompanion, KmShopError, saveSettings, setCapLift, settlePastWeeks } from '@/lib/server/korrutusmang/game';
import { parentKorrutusmangOverview } from '@/lib/server/korrutusmang/parent';
import { finishKorrutusmangRound, getKorrutusmangOverview, KorrutusmangCapError, KorrutusmangError, playKorrutusmangDuel } from '@/lib/server/korrutusmang/store';

// Korrutusmäng on a real (test) database: grading and progress, the stars
// attempt, the boss prize, the daily cap and its lift, fact mastery, crystals
// and friends, duels and the weekly challenge.

let counter = 0;
const roundId = () => `km-test-${++counter}-round`;

function at(iso: string) {
  vi.setSystemTime(new Date(iso));
}

function rightAnswers(levelId: string, seed: number, ms = 2000): KmAnswer[] {
  return generateRound(levelId, seed).map((question, questionIndex) => ({ questionIndex, answer: question.answer, ms }));
}

function finish(learner: KmLearner, levelId: string, options: { seed?: number; minutes?: number; answers?: KmAnswer[] } = {}) {
  const seed = options.seed ?? 42;
  const now = new Date().toISOString();
  const startedAt = new Date(Date.now() - (options.minutes ?? 2) * 60000).toISOString();
  return finishKorrutusmangRound(learner, { clientRoundId: roundId(), levelId, seed, startedAt, answers: options.answers ?? rightAnswers(levelId, seed) }, now);
}

// Every level of world 1 with three crowns: the boss included.
function clearWorld1(learner: KmLearner) {
  for (const level of KM_WORLDS[0].levels) finish(learner, level.id, { minutes: 1 });
}

const ledger = (learner: KmLearner, source: string) =>
  (db.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM point_ledger WHERE learner = ? AND source = ?').get(learner, source) as { total: number }).total;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at('2026-12-03T09:00:00.000Z');
  db.pragma('foreign_keys = OFF');
  db.exec(`
    DELETE FROM korrutusmang_progress; DELETE FROM korrutusmang_rounds; DELETE FROM korrutusmang_facts; DELETE FROM korrutusmang_cap_lifts;
    DELETE FROM korrutusmang_profile; DELETE FROM korrutusmang_companions; DELETE FROM korrutusmang_prizes; DELETE FROM korrutusmang_weeks;
    DELETE FROM korrutusmang_duels; DELETE FROM point_ledger; DELETE FROM attempts;
    UPDATE korrutusmang_settings SET capMinutes = 20, bossPrizeStars = 2, weeklyPrizeStars = 3, familyGoalCrowns = 40, familyGoalStars = 1, kiurSpeedSeconds = 8;
  `);
  db.pragma('foreign_keys = ON');
  syncLearningExerciseCatalog();
  updateChildLearningExerciseStatus(KORRUTUSMANG_EXERCISE_ID, 'kiur', 'permanent');
  updateChildLearningExerciseStatus(KORRUTUSMANG_EXERCISE_ID, 'kirsi', 'permanent');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Korrutusmäng rounds', () => {
  it('grades on the server, keeps the best crowns and files a normal attempt', () => {
    const response = finish('kirsi', 'w1-l1');
    expect(response.result).toMatchObject({ finished: true, crowns: 3, firstTryCorrect: 8 });
    expect(response.gain.xp).toBe(8 * 10 + 3 * 5);
    expect(response.gain.crystals).toBe(8 + 6);
    const attempt = db.prepare("SELECT exerciseId, score, questionCount, rewardSettlementStatus FROM attempts WHERE learner = 'kirsi'").get();
    expect(attempt).toEqual({ exerciseId: KORRUTUSMANG_EXERCISE_ID, score: 8, questionCount: 8, rewardSettlementStatus: 'eligible' });
    expect(ledger('kirsi', 'reward_v2')).toBeGreaterThan(0);
    expect(response.overview.crystals).toBe(14);
  });

  it('counts a resent round once', () => {
    const seed = 7;
    const body = { clientRoundId: 'km-test-resent-1', levelId: 'w1-l1', seed, startedAt: new Date(Date.now() - 60000).toISOString(), answers: rightAnswers('w1-l1', seed) };
    finishKorrutusmangRound('kiur', body);
    finishKorrutusmangRound('kiur', body);
    expect(db.prepare("SELECT COUNT(*) AS count FROM korrutusmang_rounds WHERE learner = 'kiur'").get()).toEqual({ count: 1 });
    expect(db.prepare("SELECT COUNT(*) AS count FROM attempts WHERE learner = 'kiur'").get()).toEqual({ count: 1 });
  });

  it('holds stars back while the parent has the game hidden', () => {
    updateChildLearningExerciseStatus(KORRUTUSMANG_EXERCISE_ID, 'kiur', 'hidden');
    clearWorld1('kiur');
    expect(db.prepare("SELECT DISTINCT rewardSettlementStatus AS status FROM attempts WHERE learner = 'kiur'").all()).toEqual([{ status: 'withheld' }]);
    expect(ledger('kiur', 'korrutusmang_prize')).toBe(0);
  });

  it('pays the boss prize once, on the first win', () => {
    clearWorld1('kiur');
    expect(ledger('kiur', 'korrutusmang_prize')).toBe(2);
    finish('kiur', 'w1-l8', { seed: 99 });
    expect(ledger('kiur', 'korrutusmang_prize')).toBe(2);
  });

  it('refuses review facts beyond the level and odd ones', () => {
    clearWorld1('kiur');
    expect(() => finishKorrutusmangRound('kiur', { clientRoundId: roundId(), levelId: 'w1-l1', seed: 1, answers: [], review: [{ a: 2, b: 3, op: 'mul' }] })).toThrow(KorrutusmangError);
    expect(() => finishKorrutusmangRound('kiur', { clientRoundId: roundId(), levelId: 'w2-l5', seed: 1, answers: [], review: [{ a: 7, b: 3, op: 'div' }] })).toThrow(KorrutusmangError);
  });

  it('refuses a round for a level the map has not opened yet, so no boss prize out of order', () => {
    expect(() => finish('kiur', 'w1-l2')).toThrow('See tase on veel lukus.');
    expect(() => finish('kiur', 'w1-l8')).toThrow('See tase on veel lukus.');
    expect(() => finish('kiur', 'w2-l1')).toThrow('See tase on veel lukus.');
    expect(() => finish('kiur', 'w8-l8')).toThrow('See tase on veel lukus.');
    expect(db.prepare("SELECT COUNT(*) AS count FROM korrutusmang_rounds WHERE learner = 'kiur'").get()).toEqual({ count: 0 });
    expect(ledger('kiur', 'korrutusmang_prize')).toBe(0);
    finish('kiur', 'w1-l1');
    expect(finish('kiur', 'w1-l2').result.finished).toBe(true);
    clearWorld1('kiur');
    expect(finish('kiur', 'w2-l1').result.finished).toBe(true);
    expect(() => finish('kiur', 'w3-l1')).toThrow('See tase on veel lukus.');
  });
});

describe('the daily cap', () => {
  it('locks after the set minutes, and a parent lift opens today only', () => {
    finish('kirsi', 'w1-l1', { minutes: 7 });
    finish('kirsi', 'w1-l2', { minutes: 7 });
    finish('kirsi', 'w1-l1', { minutes: 7, seed: 8 });
    expect(getKorrutusmangOverview('kirsi').cap).toMatchObject({ minutesUsed: 21, locked: true });
    expect(() => finish('kirsi', 'w1-l3')).toThrow(KorrutusmangCapError);
    setCapLift('kirsi', true);
    expect(getKorrutusmangOverview('kirsi').cap).toMatchObject({ lifted: true, locked: false });
    finish('kirsi', 'w1-l3');
    at('2026-12-04T09:00:00.000Z');
    expect(getKorrutusmangOverview('kirsi').cap).toMatchObject({ minutesUsed: 0, lifted: false, locked: false });
  });

  it('counts a forgotten round as at most ten minutes', () => {
    finish('kiur', 'w1-l1', { minutes: 90 });
    expect(getKorrutusmangOverview('kiur').cap.minutesUsed).toBe(10);
  });
});

describe('fact mastery', () => {
  it('learns a fact after first-try right answers on two days, and Kiur also needs one quick one', () => {
    clearWorld1('kirsi');
    clearWorld1('kiur');
    const seed = 5;
    finish('kirsi', 'w2-l1', { seed });
    finish('kiur', 'w2-l1', { seed, answers: rightAnswers('w2-l1', seed, 20000) });
    at('2026-12-04T09:00:00.000Z');
    const second = finish('kirsi', 'w2-l1', { seed });
    expect(second.gain.learnt).toBeGreaterThan(0);
    expect(Object.values(second.overview.facts)).toContain('learnt');
    const slow = finish('kiur', 'w2-l1', { seed, answers: rightAnswers('w2-l1', seed, 20000) });
    expect(slow.gain.learnt).toBe(0);
    const quick = finish('kiur', 'w2-l1', { seed, answers: rightAnswers('w2-l1', seed, 3000) });
    expect(quick.gain.fast).toBeGreaterThan(0);
    expect(quick.gain.learnt).toBeGreaterThan(0);
  });

  it('offers wrongly answered facts for review', () => {
    clearWorld1('kirsi');
    for (const levelId of ['w2-l1', 'w2-l2', 'w2-l3', 'w2-l4']) finish('kirsi', levelId, { minutes: 1 });
    const questions = generateRound('w2-l5', 3);
    const answers: KmAnswer[] = [{ questionIndex: 0, answer: '999' }, ...questions.map((question, questionIndex) => ({ questionIndex, answer: question.answer }))];
    finish('kirsi', 'w2-l5', { seed: 3, answers });
    expect(getKorrutusmangOverview('kirsi').review).toEqual([questions[0].fact]);
  });
});

describe('crystals and friends', () => {
  it('buys a friend with crystals and refuses one that costs too much', () => {
    clearWorld1('kirsi');
    clearWorld1('kirsi');
    const crystals = getKorrutusmangOverview('kirsi').crystals;
    chooseCompanion('kirsi', 'siil');
    const overview = getKorrutusmangOverview('kirsi');
    expect(overview).toMatchObject({ companion: 'siil', crystals: crystals - 60 });
    expect(overview.owned).toEqual(['ukssarvik', 'siil']);
    expect(() => chooseCompanion('kirsi', 'draakon')).toThrow(KmShopError);
    expect(() => chooseCompanion('kirsi', 'rebane')).toThrow(KmShopError);
    chooseCompanion('kirsi', 'ukssarvik');
    expect(getKorrutusmangOverview('kirsi').crystals).toBe(crystals - 60);
  });

  it('starts Kiur with the fox and Kirsi with the unicorn', () => {
    expect(getKorrutusmangOverview('kiur')).toMatchObject({ companion: 'rebane', owned: ['rebane'] });
    expect(getKorrutusmangOverview('kirsi')).toMatchObject({ companion: 'ukssarvik', owned: ['ukssarvik'] });
  });

  it('moves Kirsi off a stored fox she never bought', () => {
    db.prepare("INSERT INTO korrutusmang_profile (learner, companionId) VALUES ('kirsi', 'rebane')").run();
    expect(getKorrutusmangOverview('kirsi').companion).toBe('ukssarvik');
  });
});

describe('duels', () => {
  function duelAnswers(seed: number, world: number, right: number, ms = 3000): KmAnswer[] {
    return generateDuel(seed, world).map((question, questionIndex) => ({ questionIndex, answer: questionIndex < right ? question.answer : '9999', ms }));
  }

  it('lets one child challenge and the other answer at their own level; more right answers wins', () => {
    const start = playKorrutusmangDuel('kiur', { action: 'start', clientRoundId: roundId(), seed: 11, world: 1, startedAt: new Date().toISOString(), answers: duelAnswers(11, 1, 7) });
    expect(start.duel).toMatchObject({ status: 'open', challenger: 'kiur', opponent: 'kirsi', challengerScore: 7 });
    expect(getKorrutusmangOverview('kirsi').duels.incoming?.id).toBe(start.duel.id);
    expect(() => playKorrutusmangDuel('kiur', { action: 'start', clientRoundId: roundId(), seed: 12, world: 1, answers: [] })).toThrow(KorrutusmangError);
    const reply = playKorrutusmangDuel('kirsi', { action: 'answer', duelId: start.duel.id, clientRoundId: roundId(), seed: 11, world: 1, startedAt: new Date().toISOString(), answers: duelAnswers(11, 1, 9) });
    expect(reply.duel).toMatchObject({ status: 'done', winner: 'kirsi', opponentScore: 9 });
    expect(reply.gain.crystals).toBe(12);
    expect(getKorrutusmangOverview('kiur').crystals).toBe(5);
  });

  it('refuses a world the child has not reached', () => {
    expect(() => playKorrutusmangDuel('kirsi', { action: 'start', clientRoundId: roundId(), seed: 1, world: 3, answers: [] })).toThrow(KorrutusmangError);
  });
});

describe('the weekly challenge', () => {
  it('gives the weekly prize to the leader with three days, and the family prize when the goal is met', () => {
    saveSettings({ familyGoalCrowns: 25 });
    for (const day of ['2026-11-30', '2026-12-01', '2026-12-02']) {
      at(`${day}T09:00:00.000Z`);
      finish('kiur', 'w1-l1', { minutes: 1 });
      finish('kiur', 'w1-l2', { minutes: 1 });
      finish('kirsi', 'w1-l1', { minutes: 1 });
    }
    at('2026-12-07T09:00:00.000Z');
    settlePastWeeks();
    expect(ledger('kiur', 'korrutusmang_prize')).toBe(3 + 1);
    expect(ledger('kirsi', 'korrutusmang_prize')).toBe(1);
    const week = parentKorrutusmangOverview().week;
    expect(week.lastWeek).toEqual({ weekStart: '2026-11-30', winners: ['kiur'], familyReached: true });
    settlePastWeeks();
    expect(ledger('kiur', 'korrutusmang_prize')).toBe(4);
  });

  it('gives no weekly or family stars to a child whose game is hidden, and leaves their rounds out', () => {
    saveSettings({ familyGoalCrowns: 20 });
    updateChildLearningExerciseStatus(KORRUTUSMANG_EXERCISE_ID, 'kirsi', 'hidden');
    for (const day of ['2026-11-30', '2026-12-01', '2026-12-02']) {
      at(`${day}T09:00:00.000Z`);
      finish('kiur', 'w1-l1', { minutes: 1 });
      finish('kiur', 'w1-l2', { minutes: 1 });
      finish('kirsi', 'w1-l1', { minutes: 1 });
      finish('kirsi', 'w1-l2', { minutes: 1 });
      finish('kirsi', 'w1-l3', { minutes: 1 });
    }
    at('2026-12-07T09:00:00.000Z');
    settlePastWeeks();
    // Kirsi had more crowns, but her game was hidden: Kiur wins, and his 18
    // crowns alone fall short of the family goal of 20.
    expect(ledger('kirsi', 'korrutusmang_prize')).toBe(0);
    expect(ledger('kiur', 'korrutusmang_prize')).toBe(3);
    expect(parentKorrutusmangOverview().week.lastWeek).toEqual({ weekStart: '2026-11-30', winners: ['kiur'], familyReached: false });
    // Switching the game on later does not pay a closed week.
    updateChildLearningExerciseStatus(KORRUTUSMANG_EXERCISE_ID, 'kirsi', 'permanent');
    settlePastWeeks();
    expect(ledger('kirsi', 'korrutusmang_prize')).toBe(0);
  });
});
