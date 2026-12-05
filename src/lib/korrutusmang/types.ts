// Korrutusmäng: the multiplication and division game (plan: "Korrutusmäng
// plan", 5.12.2026). Types shared by the content, the client and the server.
// Everything here is pure data: a level and a seed always give the same
// questions, so the server can re-create a finished round and grade it itself.

import type { Learner } from '@/lib/tasks';

export type KmLearner = Learner;

// What is drawn above the question.
export type KmVisual =
  // `groups` baskets with `size` things in each.
  | { kind: 'groups'; groups: number; size: number; emoji: string }
  // A grid of `rows` rows with `cols` things in each.
  | { kind: 'array'; rows: number; cols: number; emoji: string }
  // Jumps of `step` on a number line, `count` of them already made.
  | { kind: 'jumps'; step: number; count: number }
  // `total` things to share between `parts` children.
  | { kind: 'share'; total: number; parts: number; emoji: string; person: string };

// The three-part solution shown after a wrong answer, and behind "Miks?".
export type KmExplanation = {
  what: string;
  how: string;
  why: string;
};

// The fact a question practises: a × b (a ≤ b) or a : b.
export type KmFact = { a: number; b: number; op: 'mul' | 'div' };

export type KmQuestion = {
  id: string;
  prompt: string;
  visual?: KmVisual;
  // 'choice': tap one of `options`. 'number': type the answer on the keypad.
  input: 'choice' | 'number';
  options: string[];
  answer: string;
  fact?: KmFact;
  // A weak fact brought back for review.
  review?: boolean;
  explanation: KmExplanation;
};

export type KmLevelKind = 'avasta' | 'harjuta' | 'boss';

export type KmLevel = {
  id: string;
  world: number;
  index: number;
  kind: KmLevelKind;
  title: string;
  goal: string;
  emoji: string;
  questionCount: number;
};

export type KmWorld = {
  id: number;
  name: string;
  emoji: string;
  description: string;
  // false: drawn on the map but not built yet.
  ready: boolean;
  levels: KmLevel[];
};

// One answer the child gave, in the order given. A question answered wrongly
// comes back later in the round, so it can appear more than once.
export type KmAnswer = { questionIndex: number; answer: string };

export type KmRoundResult = {
  total: number;
  firstTryCorrect: number;
  wrong: number;
  finished: boolean;
  crowns: 0 | 1 | 2 | 3;
};

export type KmLevelProgress = { levelId: string; bestCrowns: number; plays: number };

export type KmOverview = {
  learner: KmLearner;
  startWorld: number;
  progress: KmLevelProgress[];
};

export type KmFinishRequest = {
  clientRoundId: string;
  levelId: string;
  seed: number;
  startedAt: string;
  answers: KmAnswer[];
};

export type KmFinishResponse = {
  result: KmRoundResult;
  bestCrowns: number;
  overview: KmOverview;
};
