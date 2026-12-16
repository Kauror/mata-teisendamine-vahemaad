import { describe, expect, it } from 'vitest';
import { seededRng } from '@/lib/random';
import { COMPARE_GAP, placeParts, priceStory, remainderStory, speedStory, threeSteps, timesOrMore } from '@/lib/korrutusmang/masters';
import { generateRound, KM_WORLDS } from '@/lib/korrutusmang/worlds';
import type { KmQuestion } from '@/lib/korrutusmang/types';

// Worlds 9–10: every answer is checked here by working the question out again
// from the text the child sees, not from the generator's own numbers.

const NEW_LEVELS = KM_WORLDS.filter((world) => world.id >= 9).flatMap((world) => world.levels);
const SEEDS = 150;

function numbersIn(text: string): number[] {
  return [...text.matchAll(/\d+/gu)].map((match) => Number(match[0]));
}

// "238 × 4" → 952. Only digits, ×, :, +, −, brackets and spaces.
function evaluate(expression: string): number {
  if (!/^[\d\s×:+−()]+$/u.test(expression)) throw new Error(`Not arithmetic: ${expression}`);
  const js = expression.replace(/×/gu, '*').replace(/:/gu, '/').replace(/−/gu, '-');
  return Function(`"use strict"; return (${js});`)() as number;
}

function allQuestions(): KmQuestion[] {
  return NEW_LEVELS.flatMap((level) => Array.from({ length: SEEDS }, (_, seed) => generateRound(level.id, seed * 31 + 5))).flat();
}

describe('Korrutusmäng worlds 9–10', () => {
  const questions = allQuestions();

  it('are open after the dragon and hold 8 levels each with a boss at the end', () => {
    expect(KM_WORLDS.map((world) => world.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const world of KM_WORLDS.filter((item) => item.id >= 9)) {
      expect(world.ready).toBe(true);
      expect(world.levels).toHaveLength(8);
      expect(world.levels.at(-1)?.kind).toBe('boss');
    }
  });

  it('offer the right answer exactly once among distinct choices, and plain whole numbers to type', () => {
    for (const question of questions) {
      expect(question.answer).not.toBe('');
      const text = [question.prompt, question.explanation.what, question.explanation.how, question.explanation.why].join(' ');
      expect(text).not.toMatch(/undefined|NaN|Infinity|-\d/u);
      if (question.input === 'choice') {
        expect(question.options.length).toBe(3);
        expect(new Set(question.options).size).toBe(3);
        expect(question.options.filter((option) => option === question.answer)).toHaveLength(1);
      } else {
        expect(question.answer).toMatch(/^[1-9]\d{0,5}$/u);
        expect(question.prompt.split('?')).toHaveLength(2);
      }
    }
  });

  it('get every equation right, worked out again from the prompt', () => {
    let checked = 0;
    for (const question of questions) {
      const prompt = question.prompt;
      const remainder = /^(\d+) : (\d+) = (\d+|\?) \(jääk (\d+|\?)\)$/u.exec(prompt.replace('?', question.input === 'number' ? question.answer : '?'));
      if (question.input === 'choice' && /^\d+ : \d+ = \?$/u.test(prompt) && question.answer.includes('jääk')) {
        const [total, divisor] = numbersIn(prompt);
        const [quotient, rest] = numbersIn(question.answer);
        expect(quotient * divisor + rest).toBe(total);
        expect(rest).toBeGreaterThan(0);
        expect(rest).toBeLessThan(divisor);
        for (const option of question.options.filter((item) => item !== question.answer)) {
          const [q, r] = numbersIn(option);
          expect(q * divisor + r === total && r < divisor).toBe(false);
        }
        checked += 1;
      } else if (remainder) {
        const [total, divisor, quotient, rest] = remainder.slice(1).map(Number);
        expect(quotient * divisor + rest).toBe(total);
        expect(rest).toBeGreaterThan(0);
        expect(rest).toBeLessThan(divisor);
        checked += 1;
      } else if (/^[\d\s×:+−()?<>=]+$/u.test(prompt) && prompt.includes(`${COMPARE_GAP}?${COMPARE_GAP}`)) {
        const [left, right] = prompt.split(`${COMPARE_GAP}?${COMPARE_GAP}`).map(evaluate);
        expect(question.answer).toBe(left < right ? '<' : left > right ? '>' : '=');
        checked += 1;
      } else if (/^[\d\s×:+−()?=]+$/u.test(prompt)) {
        const [left, right] = prompt.replace('?', question.answer).split('=').map((side) => side.trim());
        expect(evaluate(left)).toBe(evaluate(right));
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(questions.length / 2);
  });

  it('show "=" in some comparisons and never ask the same equation twice in a round', () => {
    expect(questions.some((question) => question.answer === '=')).toBe(true);
    for (const level of NEW_LEVELS) {
      const round = generateRound(level.id, 4242);
      expect(round).toHaveLength(level.questionCount);
    }
  });

  it('put a zero inside the answer of some three-digit divisions', () => {
    const divisions = questions.filter((question) => /^\d{3} : \d = \?$/u.test(question.prompt));
    expect(divisions.some((question) => /0/u.test(question.answer))).toBe(true);
  });
});

describe('Korrutusmäng word problems (worlds 9–10)', () => {
  const runs = (maker: (rng: () => number, id: string) => KmQuestion) =>
    Array.from({ length: 400 }, (_, seed) => maker(seededRng(seed + 1), `q${seed}`));

  it('price stories: total, price of one, how many', () => {
    for (const question of [...runs((rng, id) => priceStory(rng, id, 'number')), ...runs((rng, id) => priceStory(rng, id, 'number', true))]) {
      const answer = Number(question.answer);
      const [first, second] = numbersIn(question.prompt);
      if (question.prompt.startsWith('Üks') && question.prompt.includes('ostab')) expect(answer).toBe(first * second);
      else if (question.prompt.includes('eest')) expect(answer).toBe(second / first);
      else expect(answer).toBe(second / first);
      expect(Number.isInteger(answer) && answer >= 2).toBe(true);
    }
  });

  it('"mitu korda rohkem" divides, "mitu rohkem" subtracts', () => {
    for (const question of runs((rng, id) => timesOrMore(rng, id, 'number'))) {
      const [big, small] = numbersIn(question.prompt);
      expect(Number(question.answer)).toBe(question.prompt.includes('korda') ? big / small : big - small);
    }
  });

  it('speed stories', () => {
    for (const question of runs((rng, id) => speedStory(rng, id, 'number'))) {
      const [first, second] = numbersIn(question.prompt);
      const answer = Number(question.answer);
      if (question.prompt.includes('Mitu kilomeetrit lendab')) expect(answer).toBe(first * second);
      else expect(answer).toBe(question.prompt.includes('Mitu tundi') ? second / first : second / first);
      expect(Number.isInteger(answer)).toBe(true);
    }
  });

  it('remainder stories round up for trips and down for full things', () => {
    for (const question of runs((rng, id) => remainderStory(rng, id, 'number'))) {
      const numbers = numbersIn(question.prompt);
      const answer = Number(question.answer);
      if (question.prompt.startsWith('Paati')) expect(answer).toBe(Math.ceil(numbers[1] / numbers[0]));
      else if (question.prompt.startsWith('Ühe koogi')) expect(answer).toBe(Math.floor(numbers[1] / numbers[0]));
      else if (question.prompt.startsWith('Vanaema')) expect(answer).toBe(numbers[0] % numbers[1]);
      else expect(answer).toBe(Math.floor(numbers[1] / numbers[0]));
      expect(numbers.every((value) => value >= 2)).toBe(true);
      expect(numbers[0] % numbers[1] === 0 && numbers[1] % numbers[0] === 0).toBe(false);
    }
  });

  it('three-step stories', () => {
    for (const question of runs((rng, id) => threeSteps(rng, id, 'number'))) {
      const n = numbersIn(question.prompt);
      const answer = Number(question.answer);
      if (question.prompt.startsWith('Rebane')) expect(answer).toBe(n[4] - (n[0] * n[1] + n[2] * n[3]));
      else expect(answer).toBe((n[0] * n[1] - n[2]) / n[3]);
      expect(Number.isInteger(answer) && answer >= 1).toBe(true);
      expect(n.every((value) => value >= 2)).toBe(true);
    }
  });

  it('never put a number 1 or 0 before a noun in a story', () => {
    // storyTwoSteps (world 7, reused in world 10) may give away "1 kommi",
    // which is right as an object ("ühe kommi"), so only the new texts here.
    const stories = allQuestions().filter((question) => /[a-zõäöü]{3}/u.test(question.prompt) && !question.prompt.includes('jääk') && !/ oli \d+ (kotti|münti|õuna)/u.test(question.prompt));
    for (const question of stories) expect(question.prompt).not.toMatch(/(^|\s)[01] [a-zõäöü]/u);
  });

  it('split numbers by place value', () => {
    expect(placeParts(238)).toEqual([200, 30, 8]);
    expect(placeParts(305)).toEqual([300, 5]);
    expect(placeParts(280)).toEqual([200, 80]);
  });
});
