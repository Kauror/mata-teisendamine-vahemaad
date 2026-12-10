// Answer choices shared by every Korrutusmäng world. Rounds are replayed by
// seed, so these consume the RNG exactly as the per-world copies did
// (generatorFingerprint.test.ts holds the output fixed).

import { randomInt, shuffleWithRng, type RNG } from '@/lib/random';

export function pick<T>(rng: RNG, items: readonly T[]): T {
  return items[randomInt(rng, 0, items.length - 1)];
}

// The right answer plus near misses, in a seeded order. Never negative, never twice.
export function numberOptions(rng: RNG, answer: number, near: number[]): string[] {
  const options = new Set<number>([answer]);
  for (const value of near) {
    if (options.size >= 3) break;
    if (value >= 0 && value !== answer) options.add(value);
  }
  let spread = 1;
  while (options.size < 3) {
    if (answer + spread >= 0) options.add(answer + spread);
    if (options.size < 3 && answer - spread >= 0) options.add(answer - spread);
    spread += 1;
  }
  return shuffleWithRng(rng, [...options].map(String));
}
