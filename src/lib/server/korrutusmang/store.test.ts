import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import db from '@/lib/db';
import { syncLearningExerciseCatalog, updateChildLearningExerciseStatus } from '@/lib/learningExercises';
import { KORRUTUSMANG_EXERCISE_ID } from '@/lib/korrutusmang/exercise';
import { generateDuel, generateRound, KM_GENERATOR_VERSION, KM_GENERATOR_VERSION_C, KM_WORLDS } from '@/lib/korrutusmang/worlds';
import { factKey } from '@/lib/korrutusmang/facts';
import type { KmAnswer, KmLearner } from '@/lib/korrutusmang/types';
import { chooseCompanion, KmShopError, saveSettings, settlePastWeeks, weekView } from '@/lib/server/korrutusmang/game';
import { korrutusmangStats, parentKorrutusmangOverview } from '@/lib/server/korrutusmang/parent';
import { finishKorrutusmangRound, getKorrutusmangOverview, KorrutusmangError, playKorrutusmangDuel } from '@/lib/server/korrutusmang/store';

// Korrutusmäng on a real (test) database: grading and progress, the stars
// attempt, the boss prize, play time (no daily limit), fact mastery, crystals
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
  return finishKorrutusmangRound(learner, { clientRoundId: roundId(), levelId, seed, startedAt, answers: options.answers ?? rightAnswers(levelId, seed), generatorVersion: KM_GENERATOR_VERSION }, now);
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

describe('play time', () => {
  it('has no daily limit: a long day of play keeps going', () => {
    db.exec('UPDATE korrutusmang_settings SET capMinutes = 5');
    finish('kirsi', 'w1-l1', { minutes: 10 });
    finish('kirsi', 'w1-l2', { minutes: 10 });
    finish('kirsi', 'w1-l3', { minutes: 10 });
    expect(finish('kirsi', 'w1-l4', { minutes: 10 }).result.finished).toBe(true);
    expect(getKorrutusmangOverview('kirsi')).not.toHaveProperty('cap');
    expect(korrutusmangStats('kirsi', '2026-12-03').today).toMatchObject({ minutes: 40, rounds: 4 });
  });

  it('counts a forgotten round as at most ten minutes', () => {
    finish('kiur', 'w1-l1', { minutes: 90 });
    expect(korrutusmangStats('kiur', '2026-12-03').today.minutes).toBe(10);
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

describe('fact relapse and re-check', () => {
  // Kirsi learns the facts of a ×10 round over two days.
  function learnW2L1() {
    clearWorld1('kirsi');
    finish('kirsi', 'w2-l1', { seed: 5 });
    at('2026-12-04T09:00:00.000Z');
    finish('kirsi', 'w2-l1', { seed: 5 });
  }

  it('makes a learnt fact weak again after a miss, so it comes back for review', () => {
    learnW2L1();
    const question = generateRound('w2-l1', 5)[0];
    expect(Object.values(getKorrutusmangOverview('kirsi').facts)).toContain('learnt');
    at('2026-12-05T09:00:00.000Z');
    const answers: KmAnswer[] = generateRound('w2-l1', 5).map((item, questionIndex) => ({ questionIndex, answer: questionIndex === 0 ? '999' : item.answer }));
    finish('kirsi', 'w2-l1', { seed: 5, answers });
    const overview = getKorrutusmangOverview('kirsi');
    expect(overview.review).toContainEqual(question.fact);
    expect(overview.facts[factKey(question.fact!)]).not.toBe('learnt');
  });

  it('brings a learnt fact back as a check after a week without it', () => {
    learnW2L1();
    expect(getKorrutusmangOverview('kirsi').review).toEqual([]);
    at('2026-12-12T09:00:00.000Z');
    expect(getKorrutusmangOverview('kirsi').review.length).toBeGreaterThan(0);
  });
});

describe('generator versions', () => {
  // A Peeglisaal seed whose questions differ between the two versions.
  function differingSeed() {
    for (let seed = 1; seed < 500; seed += 1) {
      const old = generateRound('w4-l5', seed, [], KM_GENERATOR_VERSION_C);
      const now = generateRound('w4-l5', seed, [], KM_GENERATOR_VERSION);
      if (old[0].answer !== now[0].answer) return seed;
    }
    throw new Error('no differing seed');
  }

  it('grades a round with no version (an older app) with km-2026-12-c, and a new one with its own', () => {
    db.prepare("INSERT INTO korrutusmang_progress (learner, levelId, bestCrowns, plays, updatedAt) SELECT 'kiur', levelId, 3, 1, '2026-12-01' FROM (SELECT 'w1-l1' AS levelId)").run();
    const seed = differingSeed();
    for (const world of KM_WORLDS.slice(0, 3)) for (const level of world.levels) finish('kiur', level.id, { minutes: 1 });
    for (const level of KM_WORLDS[3].levels.slice(0, 4)) finish('kiur', level.id, { minutes: 1 });
    const oldAnswers = generateRound('w4-l5', seed, [], KM_GENERATOR_VERSION_C).map((question, questionIndex) => ({ questionIndex, answer: question.answer }));
    const old = finishKorrutusmangRound('kiur', { clientRoundId: roundId(), levelId: 'w4-l5', seed, answers: oldAnswers });
    expect(old.result.crowns).toBe(3);
    const fresh = finish('kiur', 'w4-l5', { seed });
    expect(fresh.result.crowns).toBe(3);
    expect(() => finishKorrutusmangRound('kiur', { clientRoundId: roundId(), levelId: 'w4-l5', seed, answers: oldAnswers, generatorVersion: 'km-1999' })).toThrow(KorrutusmangError);
  });

  it('never repeats a Peeglisaal question within a round', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const prompts = generateRound('w4-l5', seed).map((question) => question.prompt);
      expect(new Set(prompts).size).toBe(prompts.length);
    }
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
  it('counts only newly earned crowns, so replaying a level adds nothing', () => {
    // Two crowns first (one wrong answer out of eight is 7/8 ≥ 80 %), then three: +1.
    const seed = 3;
    const questions = generateRound('w1-l1', seed);
    const answers: KmAnswer[] = [{ questionIndex: 0, answer: `${questions[0].answer}9` }, ...rightAnswers('w1-l1', seed)];
    expect(finish('kiur', 'w1-l1', { seed, answers }).result.crowns).toBe(2);
    expect(weekView().players.find((player) => player.learner === 'kiur')?.crowns).toBe(2);
    finish('kiur', 'w1-l1', { seed: 4 });
    finish('kiur', 'w1-l1', { seed: 5 });
    finish('kiur', 'w1-l1', { seed: 6 });
    const week = weekView();
    expect(week.players.find((player) => player.learner === 'kiur')?.crowns).toBe(3);
    expect(week.familyCrowns).toBe(3);
    // A new level still counts in full.
    finish('kiur', 'w1-l2');
    expect(weekView().players.find((player) => player.learner === 'kiur')?.crowns).toBe(6);
  });

  it('does not reach the family goal by replaying easy levels', () => {
    saveSettings({ familyGoalCrowns: 10 });
    for (const day of ['2026-11-30', '2026-12-01', '2026-12-02']) {
      at(`${day}T09:00:00.000Z`);
      for (let round = 0; round < 3; round++) {
        finish('kiur', 'w1-l1', { minutes: 1, seed: round });
        finish('kirsi', 'w1-l1', { minutes: 1, seed: round });
      }
    }
    at('2026-12-07T09:00:00.000Z');
    settlePastWeeks();
    // Eighteen three-crown rounds, but only 3 + 3 new crowns: short of 10.
    expect(parentKorrutusmangOverview().week.lastWeek?.familyReached).toBe(false);
    expect(db.prepare("SELECT COUNT(*) AS count FROM korrutusmang_prizes WHERE kind = 'family'").get()).toEqual({ count: 0 });
  });

  it('gives the weekly prize to the leader with three days, and the family prize when the goal is met', () => {
    // Kiur earns 3 + 3 new crowns, Kirsi 3; the replays on later days add none.
    saveSettings({ familyGoalCrowns: 9 });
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
    saveSettings({ familyGoalCrowns: 10 });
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
    // Kirsi had more new crowns (9), but her game was hidden: Kiur wins, and
    // his 6 new crowns alone fall short of the family goal of 10.
    expect(ledger('kirsi', 'korrutusmang_prize')).toBe(0);
    expect(ledger('kiur', 'korrutusmang_prize')).toBe(3);
    expect(parentKorrutusmangOverview().week.lastWeek).toEqual({ weekStart: '2026-11-30', winners: ['kiur'], familyReached: false });
    // Switching the game on later does not pay a closed week.
    updateChildLearningExerciseStatus(KORRUTUSMANG_EXERCISE_ID, 'kirsi', 'permanent');
    settlePastWeeks();
    expect(ledger('kirsi', 'korrutusmang_prize')).toBe(0);
  });
});

describe('parent statistics', () => {
  const studyStars = (learner: KmLearner) => (db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total FROM point_ledger
    WHERE learner = ? AND source = 'reward_v2' AND json_extract(metadataJson, '$.componentKey') = 'study'
  `).get(learner) as { total: number }).total;
  const round2 = (value: number) => Math.round(value * 100) / 100;

  it('counts play, progress and stars, and the stars match the ledger', () => {
    clearWorld1('kiur');
    const seed = 5;
    const questions = generateRound('w2-l1', seed);
    const answers: KmAnswer[] = [{ questionIndex: 0, answer: `${questions[0].answer}9` }, ...rightAnswers('w2-l1', seed)];
    finish('kiur', 'w2-l1', { seed, answers, minutes: 3 });

    const stats = korrutusmangStats('kiur', '2026-12-03');
    expect(stats.totals).toMatchObject({ rounds: 9, levelsDone: 9, levelsTotal: 80, bossesBeaten: 1, crownsPossible: 240 });
    expect(stats.totals.questions).toBe(8 * 7 + 10 + 8);
    expect(stats.today.rounds).toBe(9);
    expect(stats.today.firstTryPercent).toBe(Math.round(((stats.totals.questions - 1) / stats.totals.questions) * 100));
    expect(stats.week.rounds).toBe(9);
    expect(stats.days).toHaveLength(7);
    expect(stats.days.at(-1)).toMatchObject({ date: '2026-12-03', rounds: 9 });
    expect(stats.days.slice(0, 6).every((day) => day.rounds === 0)).toBe(true);
    expect(stats.current).toMatchObject({ world: 2, worldName: 'Jänese aas' });
    expect(stats.current.levelTitle).toBe(KM_WORLDS[1].levels[1].title);

    expect(stats.stars.boss).toBe(ledger('kiur', 'korrutusmang_prize'));
    expect(stats.stars.rounds).toBe(round2(studyStars('kiur')));
    expect(stats.stars.rounds).toBeGreaterThan(0);
    expect(stats.stars.total).toBe(round2(studyStars('kiur') + ledger('kiur', 'korrutusmang_prize')));

    expect(stats.recent).toHaveLength(9);
    expect(stats.recent[0]).toMatchObject({ levelTitle: KM_WORLDS[1].levels[0].title, world: 2, firstTryCorrect: 7, total: 8, seconds: 180, duel: false });
    expect(Object.values(stats.facts).reduce((sum, count) => sum + count, 0)).toBe(155);
    expect(stats.weakest[0]).toMatchObject({ wrong: 1 });
    expect(korrutusmangStats('kirsi', '2026-12-03').totals.rounds).toBe(0);
  });

  it('shows the weekly and family prizes and only the last fifteen rounds', () => {
    // 6 levels × 3 new crowns for Kiur and 3 for Kirsi; replays add none.
    saveSettings({ familyGoalCrowns: 21 });
    for (const day of ['2026-11-30', '2026-12-01', '2026-12-02']) {
      at(`${day}T09:00:00.000Z`);
      finish('kiur', 'w1-l1', { minutes: 1, seed: 1 });
      finish('kiur', 'w1-l2', { minutes: 1, seed: 2 });
      finish('kiur', 'w1-l3', { minutes: 1, seed: 3 });
      finish('kiur', 'w1-l4', { minutes: 1, seed: 4 });
      finish('kiur', 'w1-l5', { minutes: 1, seed: 5 });
      finish('kiur', 'w1-l6', { minutes: 1, seed: 6 });
      finish('kirsi', 'w1-l1', { minutes: 1 });
    }
    at('2026-12-07T09:00:00.000Z');
    settlePastWeeks();
    const stats = korrutusmangStats('kiur', '2026-12-07');
    expect(stats.stars).toMatchObject({ weekly: 3, family: 1, boss: 0 });
    expect(stats.stars.weekly + stats.stars.family).toBe(ledger('kiur', 'korrutusmang_prize'));
    expect(stats.recent).toHaveLength(15);
    expect(stats.recent[0].completedAt >= stats.recent[14].completedAt).toBe(true);
    expect(stats.week.rounds).toBe(0);
    expect(stats.days.map((day) => day.rounds)).toEqual([6, 6, 0, 0, 0, 0, 0]);
  });

  it('shows no round stars while the game is hidden, and writes nothing', () => {
    updateChildLearningExerciseStatus(KORRUTUSMANG_EXERCISE_ID, 'kirsi', 'hidden');
    finish('kirsi', 'w1-l1');
    const count = () => (db.prepare('SELECT (SELECT COUNT(*) FROM point_ledger) + (SELECT COUNT(*) FROM korrutusmang_rounds) + (SELECT COUNT(*) FROM korrutusmang_profile) AS n').get() as { n: number }).n;
    const before = count();
    const stats = parentKorrutusmangOverview('2026-12-03').children.find((child) => child.learner === 'kirsi')!.stats;
    expect(stats.totals.rounds).toBe(1);
    expect(stats.stars.total).toBe(0);
    expect(count()).toBe(before);
  });
});
