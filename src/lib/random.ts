export type RNG = () => number;

export function seededRng(seed: number): RNG {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomInt(rng: RNG, min: number, max: number) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

export function pickRandom<T>(rng: RNG, arr: readonly T[]) {
  return arr[randomInt(rng, 0, arr.length - 1)];
}

export function shuffleWithRng<T>(rng: RNG, arr: readonly T[]) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(rng, 0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function shuffleWithSeed<T>(arr: readonly T[], seed = Date.now()) {
  return shuffleWithRng(seededRng(seed), arr);
}

// Kordamine's own generator (a 32-bit LCG). Its draws decide the option order
// stored with a session, so it is kept as it is rather than swapped for
// seededRng; only the shuffle loop is shared.
export function lcgRng(seed: number): RNG {
  let state = seed || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// The 31-multiplier string hash (Java's), used for daily rotation seeds and
// maths option order. Its values seed stored and replayed content: never
// change it.
export function hashString31(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = (Math.imul(hash, 31) + value.charCodeAt(index)) >>> 0;
  return hash;
}

// A deterministic 32-bit seed from a string (FNV-1a over UTF-16 code units),
// e.g. from a session id. Seeds stored runs: never change it.
export function seedFromString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
