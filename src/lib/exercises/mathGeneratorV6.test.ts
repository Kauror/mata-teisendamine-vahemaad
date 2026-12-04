import { describe, expect, it } from 'vitest';
import { generateKiurMathSession } from '@/lib/exercises/kiurMath';
import { generateKirsiSession } from '@/lib/exercises/kirsiMath';
import { MATH_GENERATOR_VERSION_V5, MATH_GENERATOR_VERSION_V6, type MathGeneratorVersion } from '@/lib/exercises/mathGeneratorVersion';
import type { Difficulty, GeneratedQuestion } from '@/lib/types';

// Audit 2026-12-04 #6: in four exercises the right option was always the middle
// value (or the 2nd smallest of four), so «pick the middle» scored ~90 %
// without calculating. v6 (math-2026-12) puts the right value at a uniformly
// random rank. The v5 cases below document the defect; v5 itself stays as it
// was (mathGeneratorFingerprints.test.ts).

const SEEDS = 600;
const DIFFICULTIES: Difficulty[] = ['Lihtne', 'Keskmine', 'Raske'];

// How many options have a smaller value than the right one.
function rankOfAnswer(question: GeneratedQuestion) {
  const values = (question.choiceOptions ?? []).map(Number);
  const answer = values[question.correctAnswer];
  expect(values.every(Number.isFinite), question.question).toBe(true);
  return values.filter((value) => value < answer).length;
}

function rankShares(questions: GeneratedQuestion[], size: number) {
  const counts = Array.from({ length: size }, () => 0);
  for (const question of questions) {
    expect(question.choiceOptions, question.question).toHaveLength(size);
    counts[rankOfAnswer(question)] += 1;
  }
  return counts.map((count) => count / questions.length);
}

function kiur(topic: string, category: string, version: MathGeneratorVersion) {
  const out: GeneratedQuestion[] = [];
  for (const difficulty of DIFFICULTIES) {
    for (let seed = 1; seed <= SEEDS / DIFFICULTIES.length; seed += 1) out.push(...generateKiurMathSession(topic, category, difficulty, 1, seed, version));
  }
  return out;
}

function kirsiCounting(version: MathGeneratorVersion) {
  const out: GeneratedQuestion[] = [];
  for (let seed = 1; seed <= SEEDS / 15; seed += 1) out.push(...generateKirsiSession('Loendamine', 15, seed, version));
  return out;
}

const CASES = [
  { name: 'Ligikaudne arvutus', size: 3, tolerance: 0.3, generate: (version: MathGeneratorVersion) => kiur('arvud-10000-piires', 'Ligikaudne arvutus', version) },
  { name: 'Ümardamine', size: 3, tolerance: 0.3, generate: (version: MathGeneratorVersion) => kiur('arvud-10000-piires', 'Ümardamine', version) },
  { name: 'Vali jagatis', size: 4, tolerance: 0.3, generate: (version: MathGeneratorVersion) => kiur('jagamine-kahekohaline-uhekohaline', 'Vali jagatis', version) },
  // The counting bank holds many 20s (and some 1s), where 1..20 leaves only
  // one rank, so the spread is wider there.
  { name: 'Kirsi Loendamine', size: 3, generate: kirsiCounting, tolerance: 0.5 }
] as const;

describe('v6: the right option is not found by its value', () => {
  it.each(CASES.map((item) => [item.name, item] as const))('%s: v5 had one fixed rank', (_name, item) => {
    const shares = rankShares(item.generate(MATH_GENERATOR_VERSION_V5), item.size);
    expect(Math.max(...shares)).toBeGreaterThan(0.85);
  });

  it.each(CASES.map((item) => [item.name, item] as const))('%s: v6 spreads the right value over every rank', (_name, item) => {
    const shares = rankShares(item.generate(MATH_GENERATOR_VERSION_V6), item.size);
    const even = 1 / item.size;
    for (const share of shares) {
      expect(share).toBeGreaterThan(even * (1 - item.tolerance));
      expect(share).toBeLessThan(even * (1 + item.tolerance));
    }
  });

  it('keeps the wrong options plausible and distinct', () => {
    for (const item of CASES) {
      for (const question of item.generate(MATH_GENERATOR_VERSION_V6)) {
        const values = (question.choiceOptions ?? []).map(Number);
        expect(new Set(values).size, question.question).toBe(values.length);
        expect(values.every((value) => value > 0), question.question).toBe(true);
      }
    }
  });
});

describe('v6 wording and variety (audit 2026-12-04 P3)', () => {
  it('«Jaga sama arvuga» shows the known division and asks a different one', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const [question] = generateKiurMathSession('jagamine-kahekohaline-uhekohaline', 'Jaga sama arvuga', 'Lihtne', 1, seed, MATH_GENERATOR_VERSION_V6);
      const match = /^(\d+) : (\d+) = (\d+)\. Mitu on (\d+) : (\d+)\?$/.exec(question.question);
      expect(match, question.question).not.toBeNull();
      const [a, b, known, c, d] = match!.slice(1).map(Number);
      expect(d).toBe(b);
      expect(a / b).toBe(known);
      expect(c).not.toBe(a);
      expect(question.correctAnswer).toBe(c / b);
    }
    // v5 showed only one division under «Arvuta järgmine jagatis».
    const [old] = generateKiurMathSession('jagamine-kahekohaline-uhekohaline', 'Jaga sama arvuga', 'Lihtne', 1, 1, MATH_GENERATOR_VERSION_V5);
    expect(old.question).toMatch(/^Arvuta järgmine jagatis: \d+ : \d+$/);
  });

  it('Kirsi «Segaülesanded» does not always run in the same order', () => {
    const kinds = (version: MathGeneratorVersion, seed: number) => generateKirsiSession('Segaülesanded', 15, seed, version)
      .map((question) => question.id.startsWith('k10') ? '10' : question.id.startsWith('k20') ? '20' : 'cmp').join(',');
    const v5 = new Set(Array.from({ length: 30 }, (_, index) => kinds(MATH_GENERATOR_VERSION_V5, index + 1)));
    const v6 = new Set(Array.from({ length: 30 }, (_, index) => kinds(MATH_GENERATOR_VERSION_V6, index + 1)));
    expect(v5.size).toBe(1);
    expect(v6.size).toBeGreaterThan(20);
    // The mix itself is unchanged: five of each kind.
    for (const order of v6) {
      const parts = order.split(',');
      expect(parts.filter((part) => part === '10')).toHaveLength(5);
      expect(parts.filter((part) => part === '20')).toHaveLength(5);
      expect(parts.filter((part) => part === 'cmp')).toHaveLength(5);
    }
  });

  it('a multiplication session never asks both a × b and b × a', () => {
    const commutedPairs = (version: MathGeneratorVersion) => {
      let found = 0;
      for (let seed = 1; seed <= 300; seed += 1) {
        const facts = new Set(generateKiurMathSession('korrutamine', 'Korrutamine', 'Lihtne', 15, seed, version).map((question) => `${question.left}x${question.right}`));
        for (const fact of facts) {
          const [a, b] = fact.split('x');
          if (a !== b && facts.has(`${b}x${a}`)) found += 1;
        }
      }
      return found;
    };
    expect(commutedPairs(MATH_GENERATOR_VERSION_V5)).toBeGreaterThan(0);
    expect(commutedPairs(MATH_GENERATOR_VERSION_V6)).toBe(0);
    for (let seed = 1; seed <= 50; seed += 1) {
      expect(generateKiurMathSession('korrutamine', 'Korrutamine', 'Lihtne', 15, seed, MATH_GENERATOR_VERSION_V6)).toHaveLength(15);
    }
  });
});
