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
// comes back later in the round, so it can appear more than once. `ms` is how
// long the child thought before answering (the gentle speed rule for Kiur).
export type KmAnswer = { questionIndex: number; answer: string; ms?: number };

export type KmRoundResult = {
  total: number;
  firstTryCorrect: number;
  wrong: number;
  finished: boolean;
  crowns: 0 | 1 | 2 | 3;
};

export type KmLevelProgress = { levelId: string; bestCrowns: number; plays: number };

export type KmFactLevelName = 'new' | 'growing' | 'shaky' | 'learnt';

export type KmRankView = { level: number; title: string; xp: number; from: number; to: number | null };

export type KmBadgeView = { id: string; emoji: string; title: string; text: string; earned: boolean };

export type KmPlayerCard = {
  learner: KmLearner;
  name: string;
  rank: KmRankView;
  companion: string;
  crowns: number;
};

export type KmWeekPlayer = { learner: KmLearner; name: string; points: number; crowns: number; learnt: number; days: number; duelsWon: number };

export type KmWeekView = {
  weekStart: string;
  weekEnd: string;
  players: KmWeekPlayer[];
  familyCrowns: number;
  familyGoal: number;
  weeklyPrize: number;
  familyPrize: number;
  minDays: number;
  // Last week's outcome, for the "who won" banner.
  lastWeek: { weekStart: string; winners: KmLearner[]; familyReached: boolean } | null;
};

export type KmDuelView = {
  id: string;
  challenger: KmLearner;
  opponent: KmLearner;
  status: 'open' | 'done' | 'expired';
  createdAt: string;
  seed: number;
  challengerScore: number;
  challengerSeconds: number;
  // When each of the challenger's answers came, in seconds from the start:
  // the opponent races this "ghost".
  ghost: Array<{ at: number; correct: boolean }>;
  opponentScore: number | null;
  opponentSeconds: number | null;
  winner: KmLearner | 'draw' | null;
};

export type KmOverview = {
  learner: KmLearner;
  startWorld: number;
  progress: KmLevelProgress[];
  rank: KmRankView;
  crystals: number;
  companion: string;
  owned: string[];
  badges: KmBadgeView[];
  facts: Record<string, KmFactLevelName>;
  review: KmFact[];
  // Seconds for a quick answer (⚡), 0 when the speed rule is off. Kiur only.
  speedSeconds: number;
  duelWorld: number;
  rival: KmPlayerCard;
  week: KmWeekView;
  duels: { incoming: KmDuelView | null; outgoing: KmDuelView | null; recent: KmDuelView[] };
};

export type KmFinishRequest = {
  clientRoundId: string;
  levelId: string;
  seed: number;
  startedAt: string;
  answers: KmAnswer[];
  review?: KmFact[];
  // The question generator the round was played with. Missing on rounds from
  // an app version before km-2026-12-d, which the server reads as that one.
  generatorVersion?: string;
};

export type KmGain = { xp: number; crystals: number; learnt: number; fast: number; prizeStars: number; rankUp: boolean };

export type KmFinishResponse = {
  result: KmRoundResult;
  bestCrowns: number;
  gain: KmGain;
  overview: KmOverview;
};

// A duel round: { action: 'start' } challenges the sibling, { action: 'answer', duelId } answers a challenge.
export type KmDuelRequest = {
  action: 'start' | 'answer';
  clientRoundId: string;
  duelId?: string;
  seed: number;
  world: number;
  startedAt: string;
  answers: KmAnswer[];
};

export type KmDuelResponse = { duel: KmDuelView; gain: KmGain; overview: KmOverview };

export type KmParentSettings = {
  bossPrizeStars: number;
  weeklyPrizeStars: number;
  familyGoalCrowns: number;
  familyGoalStars: number;
  kiurSpeedSeconds: number;
};

export type KmParentChild = {
  learner: KmLearner;
  name: string;
  rank: KmRankView;
  crowns: number;
  levelsDone: number;
  learnt: number;
  minutesThisWeek: number;
  facts: Array<{ key: string; a: number; b: number; op: KmFact['op']; level: KmFactLevelName; seen: number; wrong: number }>;
  stats: KmParentStats;
};

// What the parent sees of one child's play: read from the rounds, the
// progress, the prizes and the stars ledger; nothing here is stored.
export type KmPlaySpan = { minutes: number; rounds: number; questions: number; firstTryPercent: number | null };
export type KmParentRound = {
  completedAt: string; playDate: string; levelTitle: string; world: number | null; duel: boolean;
  crowns: number; finished: boolean; firstTryCorrect: number; total: number; seconds: number;
};
export type KmParentStats = {
  today: KmPlaySpan;
  week: KmPlaySpan;
  days: Array<{ date: string; minutes: number; rounds: number }>;
  totals: {
    rounds: number; questions: number; firstTryPercent: number | null; minutes: number;
    crowns: number; crownsPossible: number; levelsDone: number; levelsTotal: number; bossesBeaten: number;
    xp: number; crystals: number;
  };
  current: { world: number; worldName: string; worldEmoji: string; levelTitle: string | null };
  stars: { rounds: number; boss: number; weekly: number; family: number; total: number };
  duels: { wins: number; losses: number; draws: number };
  facts: Record<KmFactLevelName, number>;
  weakest: Array<{ a: number; b: number; op: KmFact['op']; wrong: number; firstTry: number }>;
  recent: KmParentRound[];
};

export type KmParentOverview = { settings: KmParentSettings; children: KmParentChild[]; week: KmWeekView };
