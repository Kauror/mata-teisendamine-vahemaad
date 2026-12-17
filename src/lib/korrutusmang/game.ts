// The game layer around the levels (plan section "Game layer"): crystals,
// experience and the player's rank, animal friends to buy, badges, fact
// mastery and the weekly family challenge. Pure functions and data, shared by
// the server (which owns every number) and the client (which only shows them).

import type { KmFact, KmRoundResult } from '@/lib/korrutusmang/types';

/* ------------------------------------------------------------ crystals, XP */

// Crystals (💎) are the game's own money: earned in rounds and duels, spent
// on animal friends. They never turn into Harjutaja stars.
export function crystalsForRound(result: KmRoundResult, firstBossWin: boolean): number {
  return result.firstTryCorrect + result.crowns * 2 + (firstBossWin ? 10 : 0);
}

export const KM_DUEL_CRYSTALS = { win: 12, draw: 8, loss: 5 } as const;

export function xpForRound(result: Pick<KmRoundResult, 'firstTryCorrect' | 'crowns'>): number {
  return result.firstTryCorrect * 10 + result.crowns * 5;
}

// Ranks the child climbs with experience. Each next rank needs 200 XP more
// than the step before (0, 200, 600, 1200, …): a perfect round gives about
// 100–135 XP, so the first ranks come within days and the last in months.
export const KM_RANKS = ['Algaja', 'Rändur', 'Metsavaht', 'Rüütel', 'Võlur', 'Kangelane', 'Meister', 'Legend'] as const;

export type KmRank = { level: number; title: string; xp: number; from: number; to: number | null };

export function rankFor(xp: number): KmRank {
  let level = 1;
  while (level < KM_RANKS.length && xp >= 100 * level * (level + 1)) level += 1;
  const from = 100 * (level - 1) * level;
  const to = level < KM_RANKS.length ? 100 * level * (level + 1) : null;
  return { level, title: KM_RANKS[level - 1], xp, from, to };
}

/* -------------------------------------------------------- animal friends */

export type KmCompanion = { id: string; emoji: string; name: string; cost: number };

// The guide who walks with the child and cheers on the answers.
export const KM_COMPANIONS: KmCompanion[] = [
  { id: 'rebane', emoji: '🦊', name: 'Rebane', cost: 0 },
  { id: 'siil', emoji: '🦔', name: 'Siil', cost: 60 },
  { id: 'janes', emoji: '🐇', name: 'Jänes', cost: 100 },
  { id: 'ookull', emoji: '🦉', name: 'Öökull', cost: 160 },
  { id: 'karu', emoji: '🐻', name: 'Karu', cost: 240 },
  { id: 'hunt', emoji: '🐺', name: 'Hunt', cost: 340 },
  { id: 'hirv', emoji: '🦌', name: 'Hirv', cost: 460 },
  { id: 'ilves', emoji: '🐆', name: 'Ilves', cost: 600 },
  { id: 'ukssarvik', emoji: '🦄', name: 'Ükssarvik', cost: 800 },
  { id: 'draakon', emoji: '🐉', name: 'Draakon', cost: 1100 }
];

export const KM_DEFAULT_COMPANION = 'rebane';

// Each child's first friend, free from the start (Kaur 5.12: the fox suits
// Kiur, Kirsi gets the unicorn). For Kirsi the fox takes the unicorn's place
// in the shop, so the list still has one free friend and the same prices.
export const KM_STARTER: Record<'kiur' | 'kirsi', string> = { kiur: 'rebane', kirsi: 'ukssarvik' };

export function companionsFor(learner: 'kiur' | 'kirsi'): KmCompanion[] {
  const starter = KM_STARTER[learner];
  const starterCost = KM_COMPANIONS.find((item) => item.id === starter)?.cost ?? 0;
  return KM_COMPANIONS
    .map((item) => (item.id === starter ? { ...item, cost: 0 } : item.id === KM_DEFAULT_COMPANION && starter !== KM_DEFAULT_COMPANION ? { ...item, cost: starterCost } : item))
    .sort((a, b) => a.cost - b.cost);
}

export function findCompanion(id: string | null | undefined): KmCompanion {
  return KM_COMPANIONS.find((item) => item.id === id) ?? KM_COMPANIONS[0];
}

/* ------------------------------------------------------------- mastery */

// A fact is learnt when the child got it right on the first try on two
// different days. With the speed rule on (Kiur), one of those must also be
// quick. Being right once is "growing".
export type KmFactRow = { factKey: string; a: number; b: number; op: KmFact['op']; seen: number; firstTry: number; wrong: number; days: number; fastDays: number; lastSeenAt: string };
export type KmFactLevel = 'new' | 'growing' | 'shaky' | 'learnt';

export function factLevel(row: Pick<KmFactRow, 'seen' | 'firstTry' | 'wrong' | 'days' | 'fastDays'> | undefined, speedOn: boolean): KmFactLevel {
  if (!row || row.seen === 0) return 'new';
  if (row.days >= 2 && (!speedOn || row.fastDays >= 1)) return 'learnt';
  if (row.wrong > row.firstTry) return 'shaky';
  return 'growing';
}

// A learnt fact not asked for this many days comes back once as a check. A
// miss on it makes it weak again (server recordFacts), so a fact the child
// has slipped on returns to the review questions.
export const KM_RECHECK_DAYS = 7;

// The facts worth repeating: first the weak ones (missed, not learnt), most
// troubled first; then learnt facts not seen for KM_RECHECK_DAYS, oldest first.
export function weakFacts(rows: KmFactRow[], speedOn: boolean, limit = 4, now: string | null = null): KmFact[] {
  const weak = rows
    .filter((row) => factLevel(row, speedOn) !== 'learnt' && row.wrong > 0)
    .sort((left, right) => (right.wrong - right.firstTry) - (left.wrong - left.firstTry) || right.lastSeenAt.localeCompare(left.lastSeenAt));
  const cutoff = now ? new Date(Date.parse(now) - KM_RECHECK_DAYS * 86_400_000).toISOString() : null;
  const recheck = cutoff
    ? rows.filter((row) => factLevel(row, speedOn) === 'learnt' && row.lastSeenAt < cutoff).sort((left, right) => left.lastSeenAt.localeCompare(right.lastSeenAt))
    : [];
  return [...weak, ...recheck]
    .slice(0, limit)
    .map((row) => ({ a: row.a, b: row.b, op: row.op }));
}

/* --------------------------------------------------------------- badges */

export type KmStats = {
  crowns: number;
  threeCrownRounds: number;
  bossesBeaten: number;
  learntFacts: number;
  daysPlayed: number;
  duelsWon: number;
  companions: number;
};

export type KmBadge = { id: string; emoji: string; title: string; text: string; earned: boolean };

const BADGES: Array<{ id: string; emoji: string; title: string; text: string; test: (stats: KmStats) => boolean }> = [
  { id: 'esimene-kroon', emoji: '👑', title: 'Esimene kroon', text: 'Võida esimene kroon.', test: (stats) => stats.crowns >= 1 },
  { id: 'tapne', emoji: '🎯', title: 'Täpne nool', text: 'Läbi tase ühegi veata.', test: (stats) => stats.threeCrownRounds >= 1 },
  { id: 'valvur', emoji: '🐺', title: 'Valvuri alistaja', text: 'Alista esimene valvur.', test: (stats) => stats.bossesBeaten >= 1 },
  { id: 'kolm-valvurit', emoji: '🛡️', title: 'Kolme valvuri kangelane', text: 'Alista kolm valvurit.', test: (stats) => stats.bossesBeaten >= 3 },
  { id: 'kroonikoguja', emoji: '💰', title: 'Kroonikoguja', text: 'Kogu 50 krooni.', test: (stats) => stats.crowns >= 50 },
  { id: 'teadja-10', emoji: '📜', title: 'Saladuste teadja', text: 'Õpi selgeks 10 tehet.', test: (stats) => stats.learntFacts >= 10 },
  { id: 'teadja-50', emoji: '📚', title: 'Suur tarkus', text: 'Õpi selgeks 50 tehet.', test: (stats) => stats.learntFacts >= 50 },
  { id: 'paevad-5', emoji: '🔥', title: 'Viis mängupäeva', text: 'Mängi viiel eri päeval.', test: (stats) => stats.daysPlayed >= 5 },
  { id: 'duell', emoji: '⚔️', title: 'Duellivõitja', text: 'Võida esimene duell.', test: (stats) => stats.duelsWon >= 1 },
  { id: 'loomasober', emoji: '🐾', title: 'Loomasõber', text: 'Saa endale uus loomasõber.', test: (stats) => stats.companions >= 2 }
];

export function badgesFor(stats: KmStats): KmBadge[] {
  return BADGES.map(({ test, ...badge }) => ({ ...badge, earned: test(stats) }));
}

/* ------------------------------------------------ weekly family challenge */

// Points in the weekly challenge reward effort and progress, not raw skill,
// so a first-grader and a fourth-grader race on equal terms: every crown,
// every newly learnt fact and every day played counts, and a won duel too.
export type KmWeekEffort = { crowns: number; learnt: number; days: number; duelsWon: number };

export function weekPoints(effort: KmWeekEffort): number {
  return effort.crowns + effort.learnt * 3 + effort.days * 5 + effort.duelsWon * 3;
}

// The weekly prize needs at least this many days played that week.
export const KM_WEEK_MIN_DAYS = 3;
