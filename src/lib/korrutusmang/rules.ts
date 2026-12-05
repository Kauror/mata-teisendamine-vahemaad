// Crowns, hearts and what is open on the map (plan section "How a level
// works"). Pure functions: the client uses them to draw the map, the server to
// grade a finished round.

import type { KmAnswer, KmLevelProgress, KmQuestion, KmRoundResult, KmWorld } from '@/lib/korrutusmang/types';

export const KM_HEARTS = 3;

// The world each child starts in (plan: Kirsi has not met multiplication yet;
// Kiur has, but it is not solid, so he starts one world up). Worlds below the
// start are open for free practice.
export const KM_START_WORLD: Record<'kiur' | 'kirsi', number> = { kirsi: 1, kiur: 2 };

// Grades a round from the answers in the order they were given. A wrong answer
// costs a heart and sends the question to the back of the queue; the round is
// lost when the hearts run out. Crowns: 1 for finishing, 2 for 80% right on
// the first try, 3 for all right on the first try.
export function gradeRound(questions: KmQuestion[], answers: KmAnswer[]): KmRoundResult {
  const total = questions.length;
  const firstAnswer = new Map<number, string>();
  const solved = new Set<number>();
  let wrong = 0;
  for (const given of answers) {
    const question = questions[given.questionIndex];
    if (!question || solved.has(given.questionIndex)) continue;
    if (!firstAnswer.has(given.questionIndex)) firstAnswer.set(given.questionIndex, given.answer);
    if (given.answer === question.answer) solved.add(given.questionIndex);
    else wrong += 1;
    if (wrong >= KM_HEARTS) break;
  }
  const firstTryCorrect = questions.filter((question, index) => firstAnswer.get(index) === question.answer).length;
  const finished = wrong < KM_HEARTS && solved.size === total;
  let crowns: KmRoundResult['crowns'] = 0;
  if (finished) crowns = firstTryCorrect === total ? 3 : firstTryCorrect / total >= 0.8 ? 2 : 1;
  return { total, firstTryCorrect, wrong, finished, crowns };
}

export type KmLevelState = 'locked' | 'open' | 'done';

export function crownsByLevel(progress: KmLevelProgress[]): Map<string, number> {
  return new Map(progress.map((row) => [row.levelId, row.bestCrowns]));
}

// A world is open when the child starts in it or above it, or when the boss
// of the world before it has been beaten.
export function worldOpen(worlds: KmWorld[], worldId: number, startWorld: number, crowns: Map<string, number>): boolean {
  const world = worlds.find((item) => item.id === worldId);
  if (!world?.ready) return false;
  if (worldId <= startWorld) return true;
  const previous = worlds.find((item) => item.id === worldId - 1);
  const boss = previous?.levels.find((item) => item.kind === 'boss');
  return Boolean(boss && (crowns.get(boss.id) ?? 0) > 0);
}

// Inside an open world: the first level is open, each next one opens with a
// crown on the one before. The boss also needs 2 crowns on at least half of
// the world's other levels. Worlds below the child's start world are all open.
export function levelStates(world: KmWorld, startWorld: number, crowns: Map<string, number>): Record<string, KmLevelState> {
  const states: Record<string, KmLevelState> = {};
  const practiceOnly = world.id < startWorld;
  const normal = world.levels.filter((item) => item.kind !== 'boss');
  const twoCrownLevels = normal.filter((item) => (crowns.get(item.id) ?? 0) >= 2).length;
  world.levels.forEach((item, index) => {
    const own = crowns.get(item.id) ?? 0;
    if (own > 0) {
      states[item.id] = 'done';
      return;
    }
    if (practiceOnly || index === 0) {
      states[item.id] = 'open';
      return;
    }
    const previousDone = (crowns.get(world.levels[index - 1].id) ?? 0) > 0;
    if (item.kind === 'boss') {
      states[item.id] = previousDone && twoCrownLevels * 2 >= normal.length ? 'open' : 'locked';
      return;
    }
    states[item.id] = previousDone ? 'open' : 'locked';
  });
  return states;
}

export function worldCrowns(world: KmWorld, crowns: Map<string, number>): [number, number] {
  return [world.levels.reduce((sum, item) => sum + (crowns.get(item.id) ?? 0), 0), world.levels.length * 3];
}
