import { describe, expect, it } from 'vitest';
import { hashString31, lcgRng, seededRng, seedFromString, shuffleWithRng } from '@/lib/random';
import { buildMemoryDeck } from '@/lib/memoryPairs';

// The shuffles and hashes that were copied into remediation.ts, memoryPairs.ts,
// mathOptionOrder.ts, shared/rotation.ts, textbook/scoring.ts and the words
// test now come from lib/random.ts (audit 4.12 P3). They seed stored and
// replayed content, so each shared version must give exactly what its former
// copy gave. The copies are kept here verbatim as the reference.
const legacy = {
  remediationShuffle<T>(values: T[], seed: number) {
    const copy = [...values];
    let state = seed || 1;
    const next = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  },
  memoryShuffle<T>(values: T[], random: () => number) {
    const copy = [...values];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  },
  hash31(value: string) {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) hash = (Math.imul(hash, 31) + value.charCodeAt(index)) >>> 0;
    return hash;
  },
  vocabSeed(id: string) {
    let hash = 2166136261;
    for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    return hash;
  }
};

const VALUES = Array.from({ length: 23 }, (_, index) => `v${index}`);
const SEEDS = [0, 1, 2, 7, 42, 1234, 99999, 2 ** 31 - 1, 2 ** 32 - 1, 0xdeadbeef];

describe('shared shuffles and hashes', () => {
  it('Kordamine keeps its own generator and order', () => {
    for (const seed of SEEDS) {
      for (const length of [0, 1, 2, 5, 23]) {
        expect(shuffleWithRng(lcgRng(seed), VALUES.slice(0, length))).toEqual(legacy.remediationShuffle(VALUES.slice(0, length), seed));
      }
    }
  });

  it('the memory deck deals the same cards for the same random source', () => {
    for (const seed of SEEDS) {
      expect(shuffleWithRng(seededRng(seed), VALUES)).toEqual(legacy.memoryShuffle(VALUES, seededRng(seed)));
      expect(buildMemoryDeck(seededRng(seed))).toEqual(buildMemoryDeck(seededRng(seed)));
    }
  });

  it('the string hashes give the values they always gave', () => {
    for (const value of ['', 'kiur:2026-12-04', 'kirsi:2026-01-31', 'q-17', 'õäöü', '😀x']) {
      expect(hashString31(value)).toBe(legacy.hash31(value));
    }
    expect(hashString31('kiur:2026-12-04')).toBe(2730975492);
    for (const id of ['vs_0d6f3a64-6a3b-4a8f-9d55-1c2b3a4d5e6f', 'vs_ffffffff-ffff-4fff-bfff-ffffffffffff', 'tt_1']) {
      expect(seedFromString(id)).toBe(legacy.vocabSeed(id));
    }
  });
});
