import db from '@/lib/db';
import { addAppDays, startOfAppWeek, todayDateString } from '@/lib/appDate';
import { CHILD_PROFILES } from '@/lib/profiles';
import { KORRUTUSMANG_EXERCISE_ID } from '@/lib/korrutusmang/exercise';
import { factKey } from '@/lib/korrutusmang/facts';
import { factLevel, rankFor } from '@/lib/korrutusmang/game';
import { KM_START_WORLD, crownsByLevel, levelStates } from '@/lib/korrutusmang/rules';
import { findLevel, KM_WORLDS } from '@/lib/korrutusmang/worlds';
import type { KmFact, KmFactLevelName, KmLearner, KmParentOverview, KmParentRound, KmParentStats, KmPlaySpan } from '@/lib/korrutusmang/types';
import { crownTotal, crystalsOf, getSettings, highestOpenWorld, KM_LEARNERS, minutesThisWeek, parentFacts, speedSecondsFor, totalXp, weekView } from '@/lib/server/korrutusmang/game';

// What the parent sees of Korrutusmäng: the settings, and per child the
// play statistics, rank, crowns, levels done and every fact with how well it is known.
export function parentKorrutusmangOverview(today = todayDateString()): KmParentOverview {
  const settings = getSettings();
  return {
    settings,
    week: weekView(today),
    children: KM_LEARNERS.map((learner) => {
      const facts = parentFacts(learner);
      const levelsDone = (db.prepare('SELECT COUNT(*) AS count FROM korrutusmang_progress WHERE learner = ? AND bestCrowns > 0').get(learner) as { count: number }).count;
      return {
        learner,
        name: CHILD_PROFILES[learner].name,
        rank: rankFor(totalXp(learner)),
        crowns: crownTotal(learner),
        levelsDone,
        learnt: facts.filter((fact) => fact.level === 'learnt').length,
        minutesThisWeek: minutesThisWeek(learner, today),
        facts,
        stats: korrutusmangStats(learner, today)
      };
    })
  };
}

/* ------------------------------------------------------------ statistics */

const RECENT_ROUNDS = 15;
const WEAKEST_FACTS = 5;
const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
// The facts the parent's table shows: 55 multiplications (smaller factor
// first) and 100 divisions.
const FACT_UNIVERSE: KmFact[] = [
  ...NUMBERS.flatMap((a) => NUMBERS.filter((b) => b >= a).map((b) => ({ a, b, op: 'mul' as const }))),
  ...NUMBERS.flatMap((row) => NUMBERS.map((column) => ({ a: row * column, b: row, op: 'div' as const })))
];

function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

function span(learner: KmLearner, from: string, to: string): KmPlaySpan {
  const row = db.prepare(`
    SELECT COUNT(*) AS rounds, COALESCE(SUM(total), 0) AS questions, COALESCE(SUM(firstTryCorrect), 0) AS firstTry,
      COALESCE(SUM(elapsedSeconds), 0) AS seconds
    FROM korrutusmang_rounds WHERE learner = ? AND playDate BETWEEN ? AND ?
  `).get(learner, from, to) as { rounds: number; questions: number; firstTry: number; seconds: number };
  return { minutes: Math.round(row.seconds / 60), rounds: row.rounds, questions: row.questions, firstTryPercent: percent(row.firstTry, row.questions) };
}

const roundStars = (value: number) => Math.round(value * 100) / 100;

// Everything the parent's statistics show for one child. Read-only.
export function korrutusmangStats(learner: KmLearner, today = todayDateString()): KmParentStats {
  const weekStart = startOfAppWeek(today);
  const todaySpan = span(learner, today, today);
  const all = span(learner, '0000-00-00', '9999-12-31');

  const dayRows = new Map((db.prepare(`
    SELECT playDate, COUNT(*) AS rounds, COALESCE(SUM(elapsedSeconds), 0) AS seconds
    FROM korrutusmang_rounds WHERE learner = ? AND playDate BETWEEN ? AND ? GROUP BY playDate
  `).all(learner, addAppDays(today, -6), today) as Array<{ playDate: string; rounds: number; seconds: number }>).map((row) => [row.playDate, row]));
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addAppDays(today, index - 6);
    const row = dayRows.get(date);
    return { date, minutes: Math.round((row?.seconds ?? 0) / 60), rounds: row?.rounds ?? 0 };
  });

  const progress = db.prepare('SELECT levelId, bestCrowns, plays FROM korrutusmang_progress WHERE learner = ?').all(learner) as Array<{ levelId: string; bestCrowns: number; plays: number }>;
  const crowns = crownsByLevel(progress);
  const readyLevels = KM_WORLDS.filter((world) => world.ready).flatMap((world) => world.levels);
  const levelsDone = readyLevels.filter((level) => (crowns.get(level.id) ?? 0) > 0).length;
  const bossesBeaten = readyLevels.filter((level) => level.kind === 'boss' && (crowns.get(level.id) ?? 0) > 0).length;

  // Where the child is now: the first level still to win in the highest
  // world the map has opened for them.
  const worldId = highestOpenWorld(learner);
  const world = KM_WORLDS.find((item) => item.id === worldId) ?? KM_WORLDS[0];
  const states = levelStates(world, KM_START_WORLD[learner], crowns);
  const next = world.levels.find((level) => states[level.id] === 'open');

  // Stars from the game: each round is a normal attempt whose own stars are
  // the 'study' component of reward_v2 in the ledger; prizes are their own rows.
  const roundStarsTotal = (db.prepare(`
    SELECT COALESCE(SUM(point_ledger.amount), 0) AS stars FROM point_ledger
    JOIN attempts ON attempts.id = point_ledger.sourceId
    WHERE point_ledger.learner = ? AND point_ledger.source = 'reward_v2'
      AND json_extract(point_ledger.metadataJson, '$.componentKey') = 'study' AND attempts.exerciseId = ?
  `).get(learner, KORRUTUSMANG_EXERCISE_ID) as { stars: number }).stars;
  const prizeRows = db.prepare(`
    SELECT korrutusmang_prizes.kind AS kind, COALESCE(SUM(point_ledger.amount), 0) AS stars FROM korrutusmang_prizes
    JOIN point_ledger ON point_ledger.id = korrutusmang_prizes.ledgerEntryId
    WHERE korrutusmang_prizes.learner = ? GROUP BY korrutusmang_prizes.kind
  `).all(learner) as Array<{ kind: 'boss' | 'weekly' | 'family'; stars: number }>;
  const prize = (kind: 'boss' | 'weekly' | 'family') => roundStars(prizeRows.find((row) => row.kind === kind)?.stars ?? 0);
  const stars = { rounds: roundStars(roundStarsTotal), boss: prize('boss'), weekly: prize('weekly'), family: prize('family'), total: 0 };
  stars.total = roundStars(stars.rounds + stars.boss + stars.weekly + stars.family);

  const duelRows = db.prepare(`
    SELECT winner FROM korrutusmang_duels WHERE status = 'done' AND (challenger = ? OR opponent = ?)
  `).all(learner, learner) as Array<{ winner: string | null }>;
  const duels = {
    wins: duelRows.filter((row) => row.winner === learner).length,
    draws: duelRows.filter((row) => row.winner === 'draw').length,
    losses: duelRows.filter((row) => row.winner !== learner && row.winner !== 'draw').length
  };

  const speedOn = speedSecondsFor(learner) > 0;
  const factRows = db.prepare('SELECT factKey, a, b, op, seen, firstTry, wrong, days, fastDays, lastSeenAt FROM korrutusmang_facts WHERE learner = ?').all(learner) as Array<{
    factKey: string; a: number; b: number; op: KmFact['op']; seen: number; firstTry: number; wrong: number; days: number; fastDays: number; lastSeenAt: string;
  }>;
  const byKey = new Map(factRows.map((row) => [row.factKey, row]));
  const facts: Record<KmFactLevelName, number> = { learnt: 0, growing: 0, shaky: 0, new: 0 };
  for (const fact of FACT_UNIVERSE) facts[factLevel(byKey.get(factKey(fact)), speedOn)] += 1;
  const weakest = factRows
    .filter((row) => row.wrong > 0 && factLevel(row, speedOn) !== 'learnt')
    .sort((left, right) => (right.wrong - right.firstTry) - (left.wrong - left.firstTry) || right.wrong - left.wrong || right.lastSeenAt.localeCompare(left.lastSeenAt))
    .slice(0, WEAKEST_FACTS)
    .map((row) => ({ a: row.a, b: row.b, op: row.op, wrong: row.wrong, firstTry: row.firstTry }));

  const recent = (db.prepare(`
    SELECT levelId, duelId, completedAt, playDate, crowns, finished, firstTryCorrect, total, elapsedSeconds
    FROM korrutusmang_rounds WHERE learner = ? ORDER BY completedAt DESC, id DESC LIMIT ?
  `).all(learner, RECENT_ROUNDS) as Array<{
    levelId: string; duelId: string | null; completedAt: string; playDate: string; crowns: number; finished: number; firstTryCorrect: number; total: number; elapsedSeconds: number;
  }>).map((row): KmParentRound => {
    const level = row.duelId ? null : findLevel(row.levelId);
    return {
      completedAt: row.completedAt,
      playDate: row.playDate,
      levelTitle: row.duelId ? 'Duell' : level?.title ?? row.levelId,
      world: level?.world ?? null,
      duel: Boolean(row.duelId),
      crowns: row.crowns,
      finished: row.finished === 1,
      firstTryCorrect: row.firstTryCorrect,
      total: row.total,
      seconds: row.elapsedSeconds
    };
  });

  return {
    today: todaySpan,
    week: span(learner, weekStart, addAppDays(weekStart, 6)),
    days,
    totals: {
      rounds: all.rounds,
      questions: all.questions,
      firstTryPercent: all.firstTryPercent,
      minutes: all.minutes,
      crowns: readyLevels.reduce((sum, level) => sum + (crowns.get(level.id) ?? 0), 0),
      crownsPossible: readyLevels.length * 3,
      levelsDone,
      levelsTotal: readyLevels.length,
      bossesBeaten,
      xp: totalXp(learner),
      crystals: crystalsOf(learner)
    },
    current: { world: world.id, worldName: world.name, worldEmoji: world.emoji, levelTitle: next?.title ?? null },
    stars,
    duels,
    facts,
    weakest,
    recent
  };
}
