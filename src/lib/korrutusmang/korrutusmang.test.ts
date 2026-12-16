import { describe, expect, it } from 'vitest';
import { gradeRound, levelStates } from '@/lib/korrutusmang/rules';
import { generateRound, KM_WORLDS } from '@/lib/korrutusmang/worlds';

describe('Korrutusmäng review questions', () => {
  it('replaces up to a third of a practice round with weak facts, and none in a boss', () => {
    const review = [{ a: 6, b: 7, op: 'mul' as const }, { a: 42, b: 6, op: 'div' as const }, { a: 7, b: 8, op: 'mul' as const }, { a: 3, b: 9, op: 'mul' as const }];
    const round = generateRound('w2-l5', 99, review);
    expect(round).toHaveLength(10);
    expect(round.filter((question) => question.review)).toHaveLength(3);
    expect(round.find((question) => question.review && question.prompt.startsWith('42'))?.answer).toBe('7');
    expect(generateRound('w2-l8', 99, review).some((question) => question.review)).toBe(false);
  });
});

describe('Korrutusmäng world 1', () => {
  const world = KM_WORLDS[0];

  it('gives the same round for the same seed', () => {
    for (const level of world.levels) {
      expect(generateRound(level.id, 1234)).toEqual(generateRound(level.id, 1234));
      expect(generateRound(level.id, 1234)).toHaveLength(level.questionCount);
    }
  });

  it('always offers the right answer once, among distinct choices, in worlds 1–5', () => {
    for (const level of KM_WORLDS.filter((item) => item.ready && item.id <= 5).flatMap((item) => item.levels)) {
      for (let seed = 0; seed < 200; seed += 1) {
        for (const question of generateRound(level.id, seed)) {
          expect(question.answer).not.toBe('');
          expect(question.explanation.what && question.explanation.how && question.explanation.why).toBeTruthy();
          if (question.input === 'choice') {
            expect(new Set(question.options).size).toBe(question.options.length);
            expect(question.options.length).toBeGreaterThanOrEqual(question.options.includes('Jah') ? 2 : 3);
            expect(question.options.filter((option) => option === question.answer)).toHaveLength(1);
          } else {
            expect(question.answer).toMatch(/^\d{1,4}$/u);
          }
          expect(question.prompt).not.toMatch(/: 0 /u);
          if (level.world >= 2 && !question.options.includes('Jah') && !question.prompt.includes('pere')) {
            expect(question.fact).toBeTruthy();
          }
        }
      }
    }
  }, 30_000);

  it('never asks a negative or zero-sized group', () => {
    for (let seed = 0; seed < 300; seed += 1) {
      for (const question of generateRound('w1-l8', seed)) {
        expect(Number.isNaN(Number(question.answer)) || Number(question.answer) >= 1).toBe(true);
      }
    }
  });
});

describe('Korrutusmäng grading', () => {
  const questions = generateRound('w1-l1', 7);
  const right = (index: number) => ({ questionIndex: index, answer: questions[index].answer });
  const wrongAnswer = (index: number) => ({ questionIndex: index, answer: `${questions[index].answer}9` });

  it('gives 3 crowns for a clean round', () => {
    expect(gradeRound(questions, questions.map((_, index) => right(index)))).toEqual({ total: 8, firstTryCorrect: 8, wrong: 0, finished: true, crowns: 3 });
  });

  it('gives 1 crown when finished with two misses out of eight', () => {
    const answers = [wrongAnswer(0), wrongAnswer(1), ...questions.map((_, index) => right(index))];
    expect(gradeRound(questions, answers)).toMatchObject({ firstTryCorrect: 6, wrong: 2, finished: true, crowns: 1 });
  });

  it('gives no crowns when the hearts run out', () => {
    const answers = [wrongAnswer(0), wrongAnswer(1), wrongAnswer(2), ...questions.map((_, index) => right(index))];
    expect(gradeRound(questions, answers)).toMatchObject({ wrong: 3, finished: false, crowns: 0 });
  });

  it('does not finish a round with unanswered questions', () => {
    expect(gradeRound(questions, [right(0)])).toMatchObject({ finished: false, crowns: 0 });
  });
});

describe('Korrutusmäng map', () => {
  const world = KM_WORLDS[0];

  it('opens world 1 one level at a time for a child who starts there', () => {
    const states = levelStates(world, 1, new Map());
    expect(states['w1-l1']).toBe('open');
    expect(states['w1-l2']).toBe('locked');
    const after = levelStates(world, 1, new Map([['w1-l1', 1]]));
    expect(after['w1-l1']).toBe('done');
    expect(after['w1-l2']).toBe('open');
  });

  it('keeps the boss shut until half the levels have two crowns', () => {
    const oneEach = new Map(world.levels.filter((level) => level.kind !== 'boss').map((level) => [level.id, 1]));
    expect(levelStates(world, 1, oneEach)['w1-l8']).toBe('locked');
    const twoEach = new Map(world.levels.filter((level) => level.kind !== 'boss').map((level, index) => [level.id, index < 4 ? 2 : 1]));
    expect(levelStates(world, 1, twoEach)['w1-l8']).toBe('open');
  });

  it('opens every level of a world below the start world for practice', () => {
    const states = levelStates(world, 2, new Map());
    expect(Object.values(states).every((state) => state === 'open')).toBe(true);
  });
});

// Puts the answer in place of "?" and checks both sides of a bare equation
// ("23 × 4 = ?", "? : 100 = 45", "(12 + 3) × 4 = ?"). Word problems return null.
function equationHolds(prompt: string, answer: string): boolean | null {
  if (!/^[\d\s×:+\-−()=?]+$/u.test(prompt) || !prompt.includes('=')) return null;
  const [left, right] = prompt.replace('?', answer).split('=');
  const evaluate = (side: string) => {
    const code = side.replace(/×/gu, '*').replace(/:/gu, '/').replace(/−/gu, '-');
    if (!/^[\d\s*/+\-()]+$/u.test(code)) return Number.NaN;
    return Function(`"use strict"; return (${code});`)() as number;
  };
  return evaluate(left) === evaluate(right);
}

describe('Korrutusmäng worlds 6–8', () => {
  const worlds = KM_WORLDS.filter((world) => world.id >= 6 && world.id <= 8);

  it('are built, with eight levels each and a boss at the end', () => {
    expect(worlds.map((world) => world.id)).toEqual([6, 7, 8]);
    for (const world of worlds) {
      expect(world.ready).toBe(true);
      expect(world.levels).toHaveLength(8);
      expect(world.levels.map((level) => level.kind === 'boss')).toEqual([false, false, false, false, false, false, false, true]);
      for (const level of world.levels) {
        expect(level.questionCount).toBe(level.kind === 'boss' ? (world.id === 8 ? 15 : 12) : 10);
        expect(generateRound(level.id, 4321)).toEqual(generateRound(level.id, 4321));
      }
    }
  });

  it('asks fair questions with the right answer for every level and many seeds', () => {
    const problems: string[] = [];
    const whole = /^(0|[1-9]\d*)$/u;
    let checkedEquations = 0;
    for (const level of worlds.flatMap((world) => world.levels)) {
      for (let seed = 0; seed < 300; seed += 1) {
        const round = generateRound(level.id, seed);
        if (round.length !== level.questionCount) problems.push(`${level.id} seed ${seed}: ${round.length} questions`);
        for (const question of round) {
          const where = `${level.id} seed ${seed}: ${question.prompt} → ${question.answer}`;
          if (!whole.test(question.answer)) problems.push(`${where}: answer is not a whole number`);
          if (!(question.explanation.what && question.explanation.how && question.explanation.why)) problems.push(`${where}: explanation missing`);
          if (/NaN|undefined|-\d/u.test(question.prompt + question.explanation.how)) problems.push(`${where}: broken text`);
          if (question.input === 'choice') {
            if (question.options.length < 3) problems.push(`${where}: only ${question.options.length} options`);
            if (new Set(question.options).size !== question.options.length) problems.push(`${where}: repeated options ${question.options}`);
            if (question.options.filter((option) => option === question.answer).length !== 1) problems.push(`${where}: answer not offered once`);
            if (!question.options.every((option) => whole.test(option))) problems.push(`${where}: bad option ${question.options}`);
          } else if (question.answer.length > 7) {
            problems.push(`${where}: longer than the keypad allows`);
          }
          const holds = equationHolds(question.prompt, question.answer);
          if (holds !== null) {
            checkedEquations += 1;
            if (!holds) problems.push(`${where}: equation does not hold`);
          }
        }
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
    expect(checkedEquations).toBeGreaterThan(10000);
  }, 60_000);
});
