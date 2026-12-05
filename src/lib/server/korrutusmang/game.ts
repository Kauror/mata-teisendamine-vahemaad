import db from '@/lib/db';
import { addAppDays, isoToAppDate, startOfAppWeek, todayDateString } from '@/lib/appDate';
import { hasActiveLearningExercise } from '@/lib/learningExercises';
import { CHILD_PROFILES } from '@/lib/profiles';
import { nowIso } from '@/lib/tasks';
import { KORRUTUSMANG_EXERCISE_ID } from '@/lib/korrutusmang/exercise';
import { factKey } from '@/lib/korrutusmang/facts';
import { badgesFor, companionsFor, factLevel, KM_STARTER, KM_WEEK_MIN_DAYS, rankFor, weakFacts, weekPoints, type KmFactRow } from '@/lib/korrutusmang/game';
import { crownsByLevel, KM_START_WORLD, levelStates, worldOpen } from '@/lib/korrutusmang/rules';
import { findLevel, KM_WORLDS } from '@/lib/korrutusmang/worlds';
import type { KmAnswer, KmCap, KmFactLevelName, KmLearner, KmParentSettings, KmPlayerCard, KmQuestion, KmWeekPlayer, KmWeekView } from '@/lib/korrutusmang/types';

// Korrutusmäng game layer on the server: the parent's settings, the daily
// time cap and its lift, fact mastery, crystals, ranks, badges and the weekly
// family challenge with its prizes. Prizes are the only stars the game adds on
// top of the normal exercise rules (plan: "stars only via the normal rules plus
// boss and weekly prizes").

const dayMonth = (date: string) => `${Number(date.slice(8, 10))}.${Number(date.slice(5, 7))}`;

export const KM_LEARNERS: KmLearner[] = ['kiur', 'kirsi'];
export const otherLearner = (learner: KmLearner): KmLearner => (learner === 'kiur' ? 'kirsi' : 'kiur');

// A round longer than this counts only this long towards the cap (a phone
// left on the table must not eat the whole day).
export const KM_MAX_ROUND_SECONDS = 600;

/* ------------------------------------------------------------- settings */

export function getSettings(): KmParentSettings {
  const row = db.prepare(`
    SELECT capMinutes, bossPrizeStars, weeklyPrizeStars, familyGoalCrowns, familyGoalStars, kiurSpeedSeconds FROM korrutusmang_settings WHERE id = 1
  `).get() as KmParentSettings | undefined;
  return row ?? { capMinutes: 20, bossPrizeStars: 2, weeklyPrizeStars: 3, familyGoalCrowns: 120, familyGoalStars: 1, kiurSpeedSeconds: 8 };
}

const SETTING_LIMITS: Record<keyof KmParentSettings, { min: number; max: number; step: number }> = {
  capMinutes: { min: 5, max: 120, step: 1 },
  bossPrizeStars: { min: 0, max: 20, step: 0.5 },
  weeklyPrizeStars: { min: 0, max: 30, step: 0.5 },
  familyGoalCrowns: { min: 5, max: 300, step: 1 },
  familyGoalStars: { min: 0, max: 20, step: 0.5 },
  kiurSpeedSeconds: { min: 0, max: 30, step: 1 }
};

export class KmSettingsError extends Error {}

export function saveSettings(input: Record<string, unknown>, now = nowIso()): KmParentSettings {
  const next = { ...getSettings() };
  for (const key of Object.keys(SETTING_LIMITS) as Array<keyof KmParentSettings>) {
    if (!(key in input)) continue;
    const value = input[key];
    const limit = SETTING_LIMITS[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < limit.min || value > limit.max || Math.round(value / limit.step) * limit.step !== value) {
      throw new KmSettingsError('Mõni seade on vigane.');
    }
    next[key] = value;
  }
  db.prepare(`
    UPDATE korrutusmang_settings SET capMinutes = ?, bossPrizeStars = ?, weeklyPrizeStars = ?, familyGoalCrowns = ?, familyGoalStars = ?, kiurSpeedSeconds = ?, updatedAt = ?
    WHERE id = 1
  `).run(next.capMinutes, next.bossPrizeStars, next.weeklyPrizeStars, next.familyGoalCrowns, next.familyGoalStars, next.kiurSpeedSeconds, now);
  return next;
}

export function speedSecondsFor(learner: KmLearner, settings = getSettings()): number {
  return learner === 'kiur' ? settings.kiurSpeedSeconds : 0;
}

/* ------------------------------------------------------------ daily cap */

export function secondsPlayed(learner: KmLearner, playDate: string): number {
  const row = db.prepare('SELECT COALESCE(SUM(elapsedSeconds), 0) AS seconds FROM korrutusmang_rounds WHERE learner = ? AND playDate = ?').get(learner, playDate) as { seconds: number };
  return row.seconds;
}

export function capFor(learner: KmLearner, playDate = todayDateString(), settings = getSettings()): KmCap {
  const minutesUsed = Math.floor(secondsPlayed(learner, playDate) / 60);
  const lifted = Boolean(db.prepare('SELECT 1 FROM korrutusmang_cap_lifts WHERE learner = ? AND playDate = ?').get(learner, playDate));
  return { minutesUsed, capMinutes: settings.capMinutes, lifted, locked: !lifted && minutesUsed >= settings.capMinutes };
}

export function setCapLift(learner: KmLearner, lifted: boolean, playDate = todayDateString(), now = nowIso()) {
  if (lifted) db.prepare('INSERT OR IGNORE INTO korrutusmang_cap_lifts (learner, playDate, createdAt) VALUES (?, ?, ?)').run(learner, playDate, now);
  else db.prepare('DELETE FROM korrutusmang_cap_lifts WHERE learner = ? AND playDate = ?').run(learner, playDate);
}

// Time a finished round adds to the day: from the device's start to the
// server's finish, at most KM_MAX_ROUND_SECONDS, at least 3 s per answer when
// the start time is missing or odd.
export function roundSeconds(startedAt: string | null, now: string, answers: number): number {
  const floor = Math.max(1, answers * 3);
  const started = startedAt ? Date.parse(startedAt) : Number.NaN;
  const finished = Date.parse(now);
  if (!Number.isFinite(started) || !Number.isFinite(finished) || started > finished) return Math.min(floor, KM_MAX_ROUND_SECONDS);
  return Math.max(Math.min(floor, KM_MAX_ROUND_SECONDS), Math.min(KM_MAX_ROUND_SECONDS, Math.round((finished - started) / 1000)));
}

/* -------------------------------------------------------------- mastery */

function factRows(learner: KmLearner): KmFactRow[] {
  return db.prepare('SELECT factKey, a, b, op, seen, firstTry, wrong, days, fastDays, lastSeenAt FROM korrutusmang_facts WHERE learner = ?').all(learner) as KmFactRow[];
}

// Records what one round taught about each fact. Returns how many facts
// became learnt and how many first-try answers were quick (⚡).
export function recordFacts(learner: KmLearner, questions: KmQuestion[], answers: KmAnswer[], playDate: string, now: string): { learnt: number; fast: number } {
  const speedSeconds = speedSecondsFor(learner);
  const speedOn = speedSeconds > 0;
  const first = new Map<number, KmAnswer>();
  for (const answer of answers) if (!first.has(answer.questionIndex)) first.set(answer.questionIndex, answer);
  let learnt = 0;
  let fast = 0;
  const read = db.prepare('SELECT seen, firstTry, wrong, days, fastDays, lastDay, lastFastDay, learntAt FROM korrutusmang_facts WHERE learner = ? AND factKey = ?');
  const write = db.prepare(`
    INSERT INTO korrutusmang_facts (learner, factKey, a, b, op, seen, firstTry, wrong, days, fastDays, lastDay, lastFastDay, learntAt, lastSeenAt)
    VALUES (@learner, @factKey, @a, @b, @op, @seen, @firstTry, @wrong, @days, @fastDays, @lastDay, @lastFastDay, @learntAt, @lastSeenAt)
    ON CONFLICT (learner, factKey) DO UPDATE SET seen = @seen, firstTry = @firstTry, wrong = @wrong, days = @days, fastDays = @fastDays,
      lastDay = @lastDay, lastFastDay = @lastFastDay, learntAt = @learntAt, lastSeenAt = @lastSeenAt
  `);
  questions.forEach((question, index) => {
    const answer = first.get(index);
    if (!question.fact || !answer) return;
    const key = factKey(question.fact);
    const row = (read.get(learner, key) as { seen: number; firstTry: number; wrong: number; days: number; fastDays: number; lastDay: string | null; lastFastDay: string | null; learntAt: string | null } | undefined)
      ?? { seen: 0, firstTry: 0, wrong: 0, days: 0, fastDays: 0, lastDay: null, lastFastDay: null, learntAt: null };
    const right = answer.answer === question.answer;
    const quick = right && speedOn && typeof answer.ms === 'number' && answer.ms > 0 && answer.ms <= speedSeconds * 1000;
    if (quick) fast += 1;
    const next = {
      seen: row.seen + 1,
      firstTry: row.firstTry + (right ? 1 : 0),
      wrong: row.wrong + (right ? 0 : 1),
      days: row.days + (right && row.lastDay !== playDate ? 1 : 0),
      fastDays: row.fastDays + (quick && row.lastFastDay !== playDate ? 1 : 0),
      lastDay: right ? playDate : row.lastDay,
      lastFastDay: quick ? playDate : row.lastFastDay,
      learntAt: row.learntAt
    };
    if (!next.learntAt && factLevel(next, speedOn) === 'learnt') {
      next.learntAt = now;
      learnt += 1;
    }
    write.run({ learner, factKey: key, a: question.fact.a, b: question.fact.b, op: question.fact.op, ...next, lastSeenAt: now });
  });
  return { learnt, fast };
}

export function factLevels(learner: KmLearner): Record<string, KmFactLevelName> {
  const speedOn = speedSecondsFor(learner) > 0;
  return Object.fromEntries(factRows(learner).map((row) => [row.factKey, factLevel(row, speedOn)]));
}

export function reviewFor(learner: KmLearner) {
  return weakFacts(factRows(learner), speedSecondsFor(learner) > 0);
}

export function parentFacts(learner: KmLearner) {
  const speedOn = speedSecondsFor(learner) > 0;
  return factRows(learner).map((row) => ({ key: row.factKey, a: row.a, b: row.b, op: row.op, level: factLevel(row, speedOn), seen: row.seen, wrong: row.wrong }));
}

/* ------------------------------------------------ crystals, rank, friends */

export function totalXp(learner: KmLearner): number {
  return (db.prepare('SELECT COALESCE(SUM(xp), 0) AS xp FROM korrutusmang_rounds WHERE learner = ?').get(learner) as { xp: number }).xp;
}

function profile(learner: KmLearner) {
  return (db.prepare('SELECT companionId, crystalsSpent FROM korrutusmang_profile WHERE learner = ?').get(learner) as { companionId: string; crystalsSpent: number } | undefined)
    ?? { companionId: KM_STARTER[learner], crystalsSpent: 0 };
}

export function crystalsOf(learner: KmLearner): number {
  const earned = (db.prepare('SELECT COALESCE(SUM(crystals), 0) AS crystals FROM korrutusmang_rounds WHERE learner = ?').get(learner) as { crystals: number }).crystals;
  return earned - profile(learner).crystalsSpent;
}

export function ownedCompanions(learner: KmLearner): string[] {
  const rows = db.prepare('SELECT companionId FROM korrutusmang_companions WHERE learner = ?').all(learner) as Array<{ companionId: string }>;
  const starter = KM_STARTER[learner];
  return [starter, ...rows.map((row) => row.companionId).filter((id) => id !== starter)];
}

// A guide the child does not own (the table's old default, the fox, for a
// child whose starter is another animal) falls back to the starter.
export function companionOf(learner: KmLearner): string {
  const chosen = profile(learner).companionId;
  return ownedCompanions(learner).includes(chosen) ? chosen : KM_STARTER[learner];
}

export class KmShopError extends Error {}

// Buys a friend when it is not owned yet (and there are crystals for it), then
// makes it the child's guide.
export function chooseCompanion(learner: KmLearner, companionId: unknown, now = nowIso()) {
  const companion = companionsFor(learner).find((item) => item.id === companionId);
  if (!companion) throw new KmShopError('Sellist looma ei ole.');
  db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO korrutusmang_profile (learner) VALUES (?)').run(learner);
    if (!ownedCompanions(learner).includes(companion.id)) {
      if (crystalsOf(learner) < companion.cost) throw new KmShopError('Sul pole veel piisavalt kristalle.');
      db.prepare('INSERT INTO korrutusmang_companions (learner, companionId, cost, createdAt) VALUES (?, ?, ?, ?)').run(learner, companion.id, companion.cost, now);
      db.prepare('UPDATE korrutusmang_profile SET crystalsSpent = crystalsSpent + ? WHERE learner = ?').run(companion.cost, learner);
    }
    db.prepare('UPDATE korrutusmang_profile SET companionId = ? WHERE learner = ?').run(companion.id, learner);
  }).immediate();
}

export function crownTotal(learner: KmLearner): number {
  return (db.prepare('SELECT COALESCE(SUM(bestCrowns), 0) AS crowns FROM korrutusmang_progress WHERE learner = ?').get(learner) as { crowns: number }).crowns;
}

function learnerCrowns(learner: KmLearner): Map<string, number> {
  const progress = db.prepare('SELECT levelId, bestCrowns, plays FROM korrutusmang_progress WHERE learner = ?').all(learner) as Array<{ levelId: string; bestCrowns: number; plays: number }>;
  return crownsByLevel(progress);
}

// The same open/locked rules as the map: a round for a level the child cannot
// reach yet is refused, so a boss prize cannot be won out of map order.
export function levelOpenFor(learner: KmLearner, levelId: string): boolean {
  const world = KM_WORLDS.find((item) => item.levels.some((level) => level.id === levelId));
  if (!world) return false;
  const crowns = learnerCrowns(learner);
  if (!worldOpen(KM_WORLDS, world.id, KM_START_WORLD[learner], crowns)) return false;
  return levelStates(world, KM_START_WORLD[learner], crowns)[levelId] !== 'locked';
}

export function highestOpenWorld(learner: KmLearner): number {
  const crowns = learnerCrowns(learner);
  let highest = 1;
  for (const world of KM_WORLDS) if (worldOpen(KM_WORLDS, world.id, KM_START_WORLD[learner], crowns)) highest = Math.max(highest, world.id);
  return highest;
}

export function badges(learner: KmLearner) {
  const rounds = db.prepare(`
    SELECT COUNT(DISTINCT playDate) AS days, SUM(CASE WHEN crowns = 3 THEN 1 ELSE 0 END) AS three FROM korrutusmang_rounds WHERE learner = ?
  `).get(learner) as { days: number; three: number | null };
  const bosses = (db.prepare('SELECT levelId FROM korrutusmang_progress WHERE learner = ? AND bestCrowns > 0').all(learner) as Array<{ levelId: string }>)
    .filter((row) => findLevel(row.levelId)?.kind === 'boss').length;
  const learnt = (db.prepare('SELECT COUNT(*) AS count FROM korrutusmang_facts WHERE learner = ? AND learntAt IS NOT NULL').get(learner) as { count: number }).count;
  const duelsWon = (db.prepare("SELECT COUNT(*) AS count FROM korrutusmang_duels WHERE status = 'done' AND winner = ?").get(learner) as { count: number }).count;
  return badgesFor({
    crowns: crownTotal(learner),
    threeCrownRounds: rounds.three ?? 0,
    bossesBeaten: bosses,
    learntFacts: learnt,
    daysPlayed: rounds.days,
    duelsWon,
    companions: ownedCompanions(learner).length
  });
}

export function playerCard(learner: KmLearner): KmPlayerCard {
  return { learner, name: CHILD_PROFILES[learner].name, rank: rankFor(totalXp(learner)), companion: companionOf(learner), crowns: crownTotal(learner) };
}

/* -------------------------------------------------------------- prizes */

// One prize per (child, kind, key): a boss's first win, a week, a family goal.
export function givePrize(learner: KmLearner, kind: 'boss' | 'weekly' | 'family', prizeKey: string, stars: number, description: string, now: string, metadata: Record<string, unknown>): number {
  if (stars <= 0) return 0;
  if (db.prepare('SELECT 1 FROM korrutusmang_prizes WHERE learner = ? AND kind = ? AND prizeKey = ?').get(learner, kind, prizeKey)) return 0;
  const ledgerEntryId = Number(db.prepare(`
    INSERT INTO point_ledger (learner, amount, source, sourceId, description, createdAt, metadataJson)
    VALUES (?, ?, 'korrutusmang_prize', ?, ?, ?, ?)
  `).run(learner, stars, `${kind}:${prizeKey}`, description, now, JSON.stringify({ kind, prizeKey, ...metadata })).lastInsertRowid);
  db.prepare('INSERT INTO korrutusmang_prizes (learner, kind, prizeKey, stars, ledgerEntryId, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
    .run(learner, kind, prizeKey, stars, ledgerEntryId, now);
  return stars;
}

/* ------------------------------------------------ weekly family challenge */

function weekEffort(learner: KmLearner, weekStart: string): KmWeekPlayer {
  const weekEnd = addAppDays(weekStart, 6);
  const rounds = db.prepare(`
    SELECT COALESCE(SUM(crowns), 0) AS crowns, COUNT(DISTINCT playDate) AS days FROM korrutusmang_rounds WHERE learner = ? AND playDate BETWEEN ? AND ?
  `).get(learner, weekStart, weekEnd) as { crowns: number; days: number };
  // learntAt and finishedAt are UTC instants; a week is reckoned in local days,
  // so compare their local dates.
  const learnt = (db.prepare('SELECT learntAt FROM korrutusmang_facts WHERE learner = ? AND learntAt IS NOT NULL').all(learner) as Array<{ learntAt: string }>)
    .filter((row) => { const day = isoToAppDate(row.learntAt); return day !== null && day >= weekStart && day <= weekEnd; }).length;
  const duelsWon = (db.prepare("SELECT finishedAt FROM korrutusmang_duels WHERE status = 'done' AND winner = ?").all(learner) as Array<{ finishedAt: string }>)
    .filter((row) => { const day = isoToAppDate(row.finishedAt); return day !== null && day >= weekStart && day <= weekEnd; }).length;
  const effort = { crowns: rounds.crowns, learnt, days: rounds.days, duelsWon };
  return { learner, name: CHILD_PROFILES[learner].name, points: weekPoints(effort), ...effort };
}

type SettledWeek = { winners: KmLearner[]; familyReached: boolean };

// Closes every past week that had play and was not closed yet: the leader
// (or leaders, on a tie) with enough days played gets the weekly prize, and
// when the family goal was reached both children who played get the family
// prize.
export function settlePastWeeks(today = todayDateString(), now = nowIso()) {
  const currentWeek = startOfAppWeek(today);
  const dates = db.prepare('SELECT DISTINCT playDate FROM korrutusmang_rounds WHERE playDate < ? ORDER BY playDate').all(currentWeek) as Array<{ playDate: string }>;
  const weeks = [...new Set(dates.map((row) => startOfAppWeek(row.playDate)))];
  const settled = new Set((db.prepare('SELECT weekStart FROM korrutusmang_weeks').all() as Array<{ weekStart: string }>).map((row) => row.weekStart));
  const due = weeks.filter((week) => !settled.has(week));
  if (!due.length) return;
  const settings = getSettings();
  db.transaction(() => {
    for (const weekStart of due) {
      // Prize stars only for a child the parent has the game switched on for
      // at settlement: rounds the parent tried on a hidden profile neither win
      // the week nor count towards the family goal.
      const players = KM_LEARNERS.map((learner) => weekEffort(learner, weekStart));
      const active = new Set(KM_LEARNERS.filter((learner) => hasActiveLearningExercise(learner, KORRUTUSMANG_EXERCISE_ID)));
      const counted = players.filter((player) => active.has(player.learner));
      const eligible = counted.filter((player) => player.days >= KM_WEEK_MIN_DAYS && player.points > 0);
      const best = Math.max(0, ...eligible.map((player) => player.points));
      const winners = eligible.filter((player) => player.points === best).map((player) => player.learner);
      const familyCrowns = counted.reduce((sum, player) => sum + player.crowns, 0);
      const familyReached = familyCrowns >= settings.familyGoalCrowns;
      for (const learner of winners) {
        givePrize(learner, 'weekly', weekStart, settings.weeklyPrizeStars, `Korrutusmängu nädala võitja (${dayMonth(weekStart)}–${dayMonth(addAppDays(weekStart, 6))})`, now, { weekStart });
      }
      if (familyReached) {
        for (const player of counted.filter((item) => item.days > 0)) {
          givePrize(player.learner, 'family', weekStart, settings.familyGoalStars, `Korrutusmängu pere eesmärk täitus (${dayMonth(weekStart)}–${dayMonth(addAppDays(weekStart, 6))})`, now, { weekStart, familyCrowns });
        }
      }
      const result: SettledWeek = { winners, familyReached };
      db.prepare('INSERT OR IGNORE INTO korrutusmang_weeks (weekStart, settledAt, resultsJson) VALUES (?, ?, ?)').run(weekStart, now, JSON.stringify({ ...result, players }));
    }
  }).immediate();
}

export function weekView(today = todayDateString()): KmWeekView {
  settlePastWeeks(today);
  const settings = getSettings();
  const weekStart = startOfAppWeek(today);
  const players = KM_LEARNERS.map((learner) => weekEffort(learner, weekStart));
  const last = db.prepare('SELECT weekStart, resultsJson FROM korrutusmang_weeks WHERE weekStart = ?').get(addAppDays(weekStart, -7)) as { weekStart: string; resultsJson: string } | undefined;
  const lastResult = last ? JSON.parse(last.resultsJson) as SettledWeek : null;
  return {
    weekStart,
    weekEnd: addAppDays(weekStart, 6),
    players,
    familyCrowns: players.reduce((sum, player) => sum + player.crowns, 0),
    familyGoal: settings.familyGoalCrowns,
    weeklyPrize: settings.weeklyPrizeStars,
    familyPrize: settings.familyGoalStars,
    minDays: KM_WEEK_MIN_DAYS,
    lastWeek: last && lastResult ? { weekStart: last.weekStart, winners: lastResult.winners, familyReached: lastResult.familyReached } : null
  };
}

export function minutesThisWeek(learner: KmLearner, today = todayDateString()): number {
  const weekStart = startOfAppWeek(today);
  const row = db.prepare('SELECT COALESCE(SUM(elapsedSeconds), 0) AS seconds FROM korrutusmang_rounds WHERE learner = ? AND playDate BETWEEN ? AND ?').get(learner, weekStart, addAppDays(weekStart, 6)) as { seconds: number };
  return Math.round(row.seconds / 60);
}
