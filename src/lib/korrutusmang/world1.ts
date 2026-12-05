// World 1, "Õunamets": what multiplication means before any table is
// learned. The child never sees the word "rühm" (Kaur 5.12: too abstract);
// things sit in baskets, nests and bags instead. Equal baskets, counting in jumps, rows of things, the × sign and
// fair sharing (the first step towards division). Built for Kirsi (1st grade),
// so numbers stay small and most answers are tapped, not typed.

import { randomInt, shuffleWithRng, type RNG } from '@/lib/random';
import { DIVIDE, TIMES } from '@/lib/korrutusmang/signs';
import type { KmQuestion, KmVisual } from '@/lib/korrutusmang/types';

type Thing = { emoji: string; many: string; container: string; inside: string; one: string; all: string };

// `many` is the partitive after a number ("3 õuna"); `container` the
// partitive of the container after a number ("3 korvi"), `inside` its
// inessive, `one` its nominative and `all` its nominative plural.
const THINGS: readonly Thing[] = [
  { emoji: '🍎', many: 'õuna', container: 'korvi', inside: 'korvis', one: 'korv', all: 'korvid' },
  { emoji: '🍄', many: 'seent', container: 'korvi', inside: 'korvis', one: 'korv', all: 'korvid' },
  { emoji: '🥚', many: 'muna', container: 'pesa', inside: 'pesas', one: 'pesa', all: 'pesad' },
  { emoji: '🌰', many: 'tõru', container: 'kotti', inside: 'kotis', one: 'kott', all: 'kotid' },
  { emoji: '🐟', many: 'kala', container: 'ämbrit', inside: 'ämbris', one: 'ämber', all: 'ämbrid' }
];

const FLOWERS = [
  { emoji: '🌳', many: 'puud' },
  { emoji: '🍎', many: 'õuna' },
  { emoji: '🌲', many: 'kuuske' }
] as const;

const JUMPERS = [
  { emoji: '🐇', name: 'Jänes' },
  { emoji: '🐸', name: 'Konn' },
  { emoji: '🦘', name: 'Känguru' }
] as const;

const STEP_WORD: Record<number, string> = { 2: 'kahe', 3: 'kolme', 5: 'viie', 10: 'kümne' };

function pick<T>(rng: RNG, items: readonly T[]): T {
  return items[randomInt(rng, 0, items.length - 1)];
}

// The right answer plus near misses, in a seeded order. Never negative, never twice.
function numberOptions(rng: RNG, answer: number, near: number[]): string[] {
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

function textOptions(rng: RNG, answer: string, others: string[]): string[] {
  const unique = [answer, ...others.filter((item, index) => item !== answer && others.indexOf(item) === index)].slice(0, 3);
  return shuffleWithRng(rng, unique);
}

function repeatedSum(size: number, groups: number) {
  return Array.from({ length: groups }, () => String(size)).join(' + ');
}

// "3 korvi, igas korvis 2 õuna. Mitu õuna on kokku?"
export function groupsCount(rng: RNG, id: string, maxGroups: number, maxSize: number): KmQuestion {
  const thing = pick(rng, THINGS);
  const groups = randomInt(rng, 2, maxGroups);
  const size = randomInt(rng, 2, maxSize);
  const total = groups * size;
  const visual: KmVisual = { kind: 'groups', groups, size, emoji: thing.emoji };
  return {
    id,
    prompt: `${groups} ${thing.container}, igas ${thing.inside} ${size} ${thing.many}. Mitu ${thing.many} on kokku?`,
    visual,
    input: 'choice',
    options: numberOptions(rng, total, [total + size, total - size, groups + size]),
    answer: String(total),
    explanation: {
      what: `On ${groups} ${thing.container} ja igas ${thing.inside} on ${size} ${thing.many}.`,
      how: `Liida kõik ${thing.all} kokku: ${repeatedSum(size, groups)} = ${total}.`,
      why: `Kui igas ${thing.inside} on sama palju, liidame arvu ${size} nii mitu korda, kui mitu ${thing.container} on.`
    }
  };
}

// "Milline liitmine sobib pildiga?" → 2 + 2 + 2
export function groupsToAddition(rng: RNG, id: string, maxGroups: number, maxSize: number): KmQuestion {
  const thing = pick(rng, THINGS);
  const groups = randomInt(rng, 2, maxGroups);
  let size = randomInt(rng, 2, maxSize);
  if (size === groups) size = size === maxSize ? size - 1 : size + 1;
  const answer = repeatedSum(size, groups);
  return {
    id,
    prompt: 'Milline liitmine sobib pildiga?',
    visual: { kind: 'groups', groups, size, emoji: thing.emoji },
    input: 'choice',
    options: textOptions(rng, answer, [repeatedSum(groups, size), `${groups} + ${size}`, repeatedSum(size, groups + 1)]),
    answer,
    explanation: {
      what: `Pildil on ${groups} ${thing.container} ja igas ${thing.inside} ${size} ${thing.many}.`,
      how: `Iga ${thing.one} annab ühe liidetava: ${answer}.`,
      why: `Arv ${size} tuleb liita ${groups} korda, sest ${thing.container} on ${groups}.`
    }
  };
}

// "Jänes hüppab kahe kaupa: 2, 4, 6, … Kuhu ta hüppab järgmiseks?"
export function skipCount(rng: RNG, id: string, step: number, maxShown: number): KmQuestion {
  const jumper = pick(rng, JUMPERS);
  const shown = randomInt(rng, 2, maxShown);
  const sequence = Array.from({ length: shown }, (_, index) => step * (index + 1));
  const answer = step * (shown + 1);
  return {
    id,
    prompt: `${jumper.emoji} ${jumper.name} hüppab ${STEP_WORD[step]} kaupa: ${sequence.join(', ')}, … Kuhu ta hüppab järgmiseks?`,
    visual: { kind: 'jumps', step, count: shown },
    input: 'choice',
    options: numberOptions(rng, answer, [answer + 1, answer - 1, answer + step]),
    answer: String(answer),
    explanation: {
      what: `Iga hüppega tuleb ${step} juurde.`,
      how: `${sequence[sequence.length - 1]} + ${step} = ${answer}.`,
      why: `${STEP_WORD[step][0].toUpperCase()}${STEP_WORD[step].slice(1)} kaupa lugedes liidame iga kord ${step}. Nii saab hiljem kiiresti korrutada.`
    }
  };
}

// "3 rida, igas reas 4 lille. Mitu lille on kokku?"
export function arrayCount(rng: RNG, id: string, maxRows: number, maxCols: number, input: 'choice' | 'number' = 'choice'): KmQuestion {
  const flower = pick(rng, FLOWERS);
  const rows = randomInt(rng, 2, maxRows);
  const cols = randomInt(rng, 2, maxCols);
  const total = rows * cols;
  return {
    id,
    prompt: `${rows} rida, igas reas ${cols} ${flower.many}. Mitu ${flower.many} on kokku?`,
    visual: { kind: 'array', rows, cols, emoji: flower.emoji },
    input,
    options: input === 'choice' ? numberOptions(rng, total, [total + cols, total - rows, rows + cols]) : [],
    answer: String(total),
    explanation: {
      what: `Ridu on ${rows} ja igas reas on ${cols} ${flower.many}.`,
      how: `${repeatedSum(cols, rows)} = ${total}, ehk ${rows} ${TIMES} ${cols} = ${total}.`,
      why: 'Read on nagu korvid: igas reas on sama palju.'
    }
  };
}

// "2 + 2 + 2 on sama mis …" → 3 × 2
export function additionToMultiplication(rng: RNG, id: string, maxGroups: number, maxSize: number): KmQuestion {
  const groups = randomInt(rng, 2, maxGroups);
  let size = randomInt(rng, 2, maxSize);
  if (size === groups) size = size === maxSize ? size - 1 : size + 1;
  const answer = `${groups} ${TIMES} ${size}`;
  return {
    id,
    prompt: `${repeatedSum(size, groups)} on sama mis …`,
    input: 'choice',
    options: textOptions(rng, answer, [`${groups} + ${size}`, `${size} ${TIMES} ${size}`, `${groups} ${TIMES} ${groups}`]),
    answer,
    explanation: {
      what: `Arv ${size} on liidetud ${groups} korda.`,
      how: `${repeatedSum(size, groups)} = ${groups} ${TIMES} ${size} = ${groups * size}.`,
      why: `Märk ${TIMES} tähendab „korda“: ${groups} ${TIMES} ${size} on ${groups} korda arv ${size}.`
    }
  };
}

// Picture of groups → "3 × 2 = ?" (typed on the keypad).
export function pictureMultiplication(rng: RNG, id: string, maxGroups: number, maxSize: number): KmQuestion {
  const thing = pick(rng, THINGS);
  const groups = randomInt(rng, 2, maxGroups);
  const size = randomInt(rng, 2, maxSize);
  const total = groups * size;
  return {
    id,
    prompt: `${groups} ${TIMES} ${size} = ?`,
    visual: { kind: 'groups', groups, size, emoji: thing.emoji },
    input: 'number',
    options: [],
    answer: String(total),
    explanation: {
      what: `${groups} ${TIMES} ${size} tähendab ${groups} ${thing.container}, igas ${size} ${thing.many}.`,
      how: `${repeatedSum(size, groups)} = ${total}.`,
      why: 'Korrutamine on sama arvu korduv liitmine, lihtsalt lühemalt kirja pandud.'
    }
  };
}

// "6 õuna jagatakse võrdselt 2 lapse vahel. Mitu õuna saab iga laps?"
export function fairShare(rng: RNG, id: string, maxParts: number, maxEach: number): KmQuestion {
  const thing = pick(rng, THINGS);
  const parts = randomInt(rng, 2, maxParts);
  const each = randomInt(rng, 1, maxEach);
  const total = parts * each;
  return {
    id,
    prompt: `${total} ${thing.many} jagatakse võrdselt ${parts} lapse vahel. Mitu ${thing.many} saab iga laps?`,
    visual: { kind: 'share', total, parts, emoji: thing.emoji, person: '🧒' },
    input: 'choice',
    options: numberOptions(rng, each, [each + 1, each - 1, parts]),
    answer: String(each),
    explanation: {
      what: `${total} asja tuleb jagada ${parts} lapse vahel nii, et kõigil oleks sama palju.`,
      how: `Jaga ükshaaval, kordamööda igale lapsele: iga laps saab ${each}. Kontroll: ${repeatedSum(each, parts)} = ${total}.`,
      why: `Võrdne jagamine on korrutamise vastand: ${total} ${DIVIDE} ${parts} = ${each}, sest ${parts} ${TIMES} ${each} = ${total}.`
    }
  };
}
