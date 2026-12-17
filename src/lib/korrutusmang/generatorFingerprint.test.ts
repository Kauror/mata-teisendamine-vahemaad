import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generateDuel, generateRound, KM_GENERATOR_VERSION, KM_GENERATOR_VERSION_C, KM_WORLDS } from '@/lib/korrutusmang/worlds';

// Every level's questions for a fixed set of seeds, hashed. A round in flight
// on a phone is replayed by seed, so a refactor of the generators (such as
// sharing pick/numberOptions) must not change a single question.
function fingerprint(rounds: unknown[]) {
  return createHash('sha256').update(JSON.stringify(rounds)).digest('hex');
}

describe('Korrutusmäng generator output stays the same for the same seed', () => {
  it('rounds of every level', () => {
    const rounds = KM_WORLDS.filter((world) => world.id <= 8).flatMap((world) => world.levels.flatMap((level) =>
      Array.from({ length: 40 }, (_, seed) => generateRound(level.id, seed * 7919 + 1, [{ a: 7, b: 8, op: 'mul' }], KM_GENERATOR_VERSION_C))));
    expect(fingerprint(rounds)).toBe('d2965699b09cbca3f66f766b6ba69cc8e4253d8845b17c2e1ba0e933f4d72248');
  });

  it('rounds of worlds 9–10', () => {
    const rounds = KM_WORLDS.filter((world) => world.id >= 9).flatMap((world) => world.levels.flatMap((level) =>
      Array.from({ length: 40 }, (_, seed) => generateRound(level.id, seed * 7919 + 1, [{ a: 7, b: 8, op: 'mul' }], KM_GENERATOR_VERSION_C))));
    expect(fingerprint(rounds)).toBe('51b96cddd36404d4f253c281d42f234d82006db26b9ba7b472f24509cfbde38b');
  });

  it('rounds of every level, current version', () => {
    const rounds = KM_WORLDS.flatMap((world) => world.levels.flatMap((level) =>
      Array.from({ length: 40 }, (_, seed) => generateRound(level.id, seed * 7919 + 1, [{ a: 7, b: 8, op: 'mul' }], KM_GENERATOR_VERSION))));
    expect(fingerprint(rounds)).toBe('6fa4c8f3de7245bc93c09ce35ae50779419f7be8c5eaa046f5739f095d889b72');
  });

  it('duels of every world', () => {
    const duels = KM_WORLDS.filter((world) => world.id <= 8).flatMap((world) => Array.from({ length: 40 }, (_, seed) => generateDuel(seed * 104729 + 3, world.id)));
    expect(fingerprint(duels)).toBe('06f36733531fe5c7fbf3bc25a3291b88ef682914ea311a1585405a01fa1c4f32');
  });
});
