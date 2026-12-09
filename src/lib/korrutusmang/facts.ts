// Multiplication and division facts for worlds 2–5: the tables, turning the
// factors around, missing numbers and division as the reverse of
// multiplication. Every question names the fact it practises (`fact`), so the
// server can track which facts a child knows (mastery, weak-fact review).
// Explanations use the strategy each table is taught with (plan: "Understand
// first, then speed").

import { randomInt, shuffleWithRng, type RNG } from '@/lib/random';
import { DIVIDE, TIMES } from '@/lib/korrutusmang/signs';
import type { KmFact, KmQuestion } from '@/lib/korrutusmang/types';

export function factKey(fact: KmFact) {
  return `${fact.a}${fact.op === 'mul' ? 'x' : 'd'}${fact.b}`;
}

// A fact is stored with the table first: 7 × 4 practises the 4 table when the
// level is about 4s. `table` is the factor the level teaches.
export type Pair = { table: number; other: number };

export function pickPair(rng: RNG, tables: readonly number[], others: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]): Pair {
  return { table: tables[randomInt(rng, 0, tables.length - 1)], other: others[randomInt(rng, 0, others.length - 1)] };
}

function times(a: number, b: number) {
  return `${a} ${TIMES} ${b}`;
}

// How to work out table × other, in the words of the table's strategy.
export function strategyFor(table: number, other: number): { how: string; why: string } {
  const product = table * other;
  switch (table) {
    case 0:
      return { how: `${times(other, 0)} = 0.`, why: 'Null korda ükskõik mis arv on alati null.' };
    case 1:
      return { how: `${times(other, 1)} = ${other}.`, why: 'Ühega korrutamine jätab arvu samaks.' };
    case 2:
      return { how: `Kahekordista: ${other} + ${other} = ${product}.`, why: `${times(2, other)} tähendab kaks korda arvu ${other}.` };
    case 3:
      return { how: `${times(2, other)} = ${2 * other}, lisa veel ${other}: ${2 * other} + ${other} = ${product}.`, why: 'Kolm korda on kaks korda ja veel üks kord.' };
    case 4:
      return { how: `Kahekordista kaks korda: ${other} + ${other} = ${2 * other}, ${2 * other} + ${2 * other} = ${product}.`, why: 'Neli on kaks korda kaks, seega kahekordistame kaks korda.' };
    case 5:
      return { how: `${times(10, other)} = ${10 * other}, pool sellest on ${product}.`, why: 'Viis on pool kümnest, nii et ka vastus on pool.' };
    case 6:
      return { how: `${times(5, other)} = ${5 * other}, lisa veel ${other}: ${5 * other} + ${other} = ${product}.`, why: 'Kuus korda on viis korda ja veel üks kord.' };
    case 7:
      return { how: `${times(5, other)} = ${5 * other} ja ${times(2, other)} = ${2 * other}. Kokku ${product}.`, why: 'Seitse on viis pluss kaks: korruta mõlemaga eraldi ja liida tulemused kokku.' };
    case 8:
      return { how: `Kahekordista kolm korda: ${other} → ${2 * other} → ${4 * other} → ${product}.`, why: 'Kaheksa on 2 × 2 × 2, seega kahekordistame kolm korda järjest.' };
    case 9:
      return { how: `${times(10, other)} = ${10 * other}, lahuta üks ${other}: ${10 * other} − ${other} = ${product}.`, why: 'Üheksa on üks vähem kui kümme.' };
    case 10:
      return { how: `Lisa arvule ${other} lõppu null: ${product}.`, why: 'Kümnega korrutades liigub iga number ühe koha võrra vasakule.' };
    default:
      return { how: `${times(table, other)} = ${product}.`, why: 'Korrutamine on sama arvu liitmine mitu korda.' };
  }
}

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

// "7 × 4 = ?" — the order of the factors varies, the strategy follows the table.
export function multiply(rng: RNG, id: string, pair: Pair, input: 'choice' | 'number'): KmQuestion {
  const { table, other } = pair;
  const product = table * other;
  const tableFirst = rng() < 0.5;
  const [a, b] = tableFirst ? [table, other] : [other, table];
  const strategy = strategyFor(table, other);
  return {
    id,
    prompt: `${times(a, b)} = ?`,
    input,
    options: input === 'choice' ? numberOptions(rng, product, [product + table, product - table, product + other, a + b]) : [],
    answer: String(product),
    fact: { a: Math.min(a, b), b: Math.max(a, b), op: 'mul' },
    explanation: {
      what: `${times(a, b)} tähendab ${a} korda arvu ${b}.`,
      how: tableFirst ? strategy.how : `Vaheta tegurid ära: ${times(b, a)} annab sama vastuse. ${strategy.how}`,
      why: strategy.why
    }
  };
}

// "4 × 7 = 7 × ?" — the turn-around rule.
export function turnAround(rng: RNG, id: string, pair: Pair): KmQuestion {
  const { table, other } = pair;
  return {
    id,
    prompt: `${times(table, other)} = ${other} ${TIMES} ?`,
    input: 'choice',
    options: numberOptions(rng, table, [other, table + 1, table * other]),
    answer: String(table),
    fact: { a: Math.min(table, other), b: Math.max(table, other), op: 'mul' },
    explanation: {
      what: 'Võrdusmärgi mõlemal poolel peab olema sama arv.',
      how: `${times(table, other)} = ${table * other} ja ${times(other, table)} = ${table * other}.`,
      why: 'Tegurite järjekord vastust ei muuda: 4 rida, igas 7 asja, on sama palju kui 7 rida, igas 4 asja.'
    }
  };
}

// "42 : 6 = ?" — division through the matching multiplication.
export function divide(rng: RNG, id: string, pair: Pair, input: 'choice' | 'number'): KmQuestion {
  const { table, other } = pair;
  const divisor = table === 0 ? 1 : table;
  const product = divisor * other;
  return {
    id,
    prompt: `${product} ${DIVIDE} ${divisor} = ?`,
    input,
    options: input === 'choice' ? numberOptions(rng, other, [other + 1, other - 1, divisor]) : [],
    answer: String(other),
    fact: { a: product, b: divisor, op: 'div' },
    explanation: {
      what: `Mitu korda mahub ${divisor} arvu ${product} sisse? Teisiti: kui suur on üks osa, kui ${product} jagada ${divisor} võrdseks osaks?`,
      how: `Mõtle korrutamisele: ${times(other, divisor)} = ${product}, seega ${product} ${DIVIDE} ${divisor} = ${other}.`,
      why: 'Jagamine on korrutamise vastand.'
    }
  };
}

// "? × 6 = 42" or "7 × ? = 42".
export function missingFactor(rng: RNG, id: string, pair: Pair, input: 'choice' | 'number'): KmQuestion {
  const { table, other } = pair;
  const product = table * other;
  const leftMissing = rng() < 0.5;
  return {
    id,
    prompt: leftMissing ? `? ${TIMES} ${table} = ${product}` : `${table} ${TIMES} ? = ${product}`,
    input,
    options: input === 'choice' ? numberOptions(rng, other, [other + 1, other - 1, table]) : [],
    answer: String(other),
    fact: { a: Math.min(table, other), b: Math.max(table, other), op: 'mul' },
    explanation: {
      what: `Otsime arvu, mis korrutatuna ${table}-ga annab ${product}.`,
      how: `Jaga: ${product} ${DIVIDE} ${table} = ${other}. Kontroll: ${times(other, table)} = ${product}.`,
      why: 'Puuduva teguri leiame jagamisega, sest jagamine on korrutamise vastand.'
    }
  };
}

// "? : 6 = 7" — the missing dividend.
export function missingDividend(rng: RNG, id: string, pair: Pair, input: 'choice' | 'number'): KmQuestion {
  const { table, other } = pair;
  const divisor = Math.max(1, table);
  const product = divisor * other;
  return {
    id,
    prompt: `? ${DIVIDE} ${divisor} = ${other}`,
    input,
    options: input === 'choice' ? numberOptions(rng, product, [product + divisor, product - divisor, divisor + other]) : [],
    answer: String(product),
    fact: { a: product, b: divisor, op: 'div' },
    explanation: {
      what: `Mis arv jagatuna ${divisor}-ga annab ${other}?`,
      how: `Korruta: ${times(other, divisor)} = ${product}.`,
      why: 'Jagatava saame tagasi, kui korrutame vastuse jagajaga.'
    }
  };
}

// "Kas 6 × 7 = 48?" — Jah / Ei.
export function trueOrFalse(rng: RNG, id: string, pair: Pair, op: 'mul' | 'div'): KmQuestion {
  const { table, other } = pair;
  const divisor = Math.max(1, table);
  const right = rng() < 0.5;
  const shift = [1, -1, table, -table, 2].filter((value) => value !== 0)[randomInt(rng, 0, 3)];
  if (op === 'mul') {
    const product = table * other;
    const shown = right ? product : Math.max(0, product + shift) === product ? product + 1 : Math.max(0, product + shift);
    return {
      id,
      prompt: `Kas ${times(table, other)} = ${shown}?`,
      input: 'choice',
      options: ['Jah', 'Ei'],
      answer: shown === product ? 'Jah' : 'Ei',
      fact: { a: Math.min(table, other), b: Math.max(table, other), op: 'mul' },
      explanation: {
        what: `Kontrolli, kas ${times(table, other)} on tõesti ${shown}.`,
        how: `${strategyFor(table, other).how}`,
        why: shown === product ? 'Jah, see on õige.' : `Õige vastus on ${product}, mitte ${shown}.`
      }
    };
  }
  const product = divisor * other;
  const shown = right ? other : Math.max(0, other + (shift > 0 ? 1 : -1)) === other ? other + 1 : Math.max(0, other + (shift > 0 ? 1 : -1));
  return {
    id,
    prompt: `Kas ${product} ${DIVIDE} ${divisor} = ${shown}?`,
    input: 'choice',
    options: ['Jah', 'Ei'],
    answer: shown === other ? 'Jah' : 'Ei',
    fact: { a: product, b: divisor, op: 'div' },
    explanation: {
      what: `Kontrolli korrutamisega: kas ${times(shown, divisor)} = ${product}?`,
      how: `${times(shown, divisor)} = ${shown * divisor}.`,
      why: shown === other ? 'Klapib, seega on tehe õige.' : `Ei klapi. Õige on ${product} ${DIVIDE} ${divisor} = ${other}.`
    }
  };
}

// "Milline tehe ei kuulu perekonda 6, 7, 42?" — the fact family.
export function factFamily(rng: RNG, id: string, pair: Pair): KmQuestion {
  const { table, other } = pair;
  const a = Math.max(2, table);
  const b = other === a ? other + 1 : other;
  const product = a * b;
  const members = [times(a, b), times(b, a), `${product} ${DIVIDE} ${a}`, `${product} ${DIVIDE} ${b}`];
  const stranger = a + 1 === b ? a + 2 : a + 1;
  const intruder = `${product} ${DIVIDE} ${stranger}`;
  const shown = shuffleWithRng(rng, [...shuffleWithRng(rng, members).slice(0, 2), intruder]);
  return {
    id,
    prompt: `Arvud ${a}, ${b} ja ${product} moodustavad tehete pere. Milline tehe sellesse perre ei kuulu?`,
    input: 'choice',
    options: shown,
    answer: intruder,
    fact: { a: Math.min(a, b), b: Math.max(a, b), op: 'mul' },
    explanation: {
      what: `Selle pere kõigis tehetes on ainult arvud ${a}, ${b} ja ${product}.`,
      how: `${times(a, b)} = ${product}, ${times(b, a)} = ${product}, ${product} ${DIVIDE} ${a} = ${b} ja ${product} ${DIVIDE} ${b} = ${a}.`,
      why: `Tehtes ${intruder} on arv ${stranger}, mis siia perre ei kuulu.`
    }
  };
}

// "5 kotti, igas 4 tõru. Mitu tõru on kokku?" — a fact in a tiny story.
const STORY_THINGS = [
  { emoji: '🌰', many: 'tõru', container: 'kotti', inside: 'kotis' },
  { emoji: '🍯', many: 'meepurki', container: 'riiulit', inside: 'riiulis' },
  { emoji: '🪙', many: 'münti', container: 'kirstu', inside: 'kirstus' },
  { emoji: '🥕', many: 'porgandit', container: 'peenart', inside: 'peenras' }
] as const;

export function storyMultiply(rng: RNG, id: string, pair: Pair, input: 'choice' | 'number'): KmQuestion {
  const thing = STORY_THINGS[randomInt(rng, 0, STORY_THINGS.length - 1)];
  const { table, other } = pair;
  const groups = Math.max(2, other);
  const product = table * groups;
  const strategy = strategyFor(table, groups);
  return {
    id,
    prompt: `${groups} ${thing.container}, igas ${thing.inside} ${table} ${thing.many}. Mitu ${thing.many} on kokku?`,
    visual: groups * table <= 30 ? { kind: 'groups', groups, size: table, emoji: thing.emoji } : undefined,
    input,
    options: input === 'choice' ? numberOptions(rng, product, [product + table, product - table, groups + table]) : [],
    answer: String(product),
    fact: { a: Math.min(table, groups), b: Math.max(table, groups), op: 'mul' },
    explanation: {
      what: `${groups} korda ${table}: ${times(groups, table)}.`,
      how: strategy.how,
      why: strategy.why
    }
  };
}

// A review question for a fact the child has found hard (weak-fact review).
export function reviewFact(rng: RNG, id: string, fact: KmFact): KmQuestion {
  if (fact.op === 'div') {
    const divisor = Math.max(1, fact.b);
    return divide(rng, id, { table: divisor, other: Math.floor(fact.a / divisor) }, 'number');
  }
  return multiply(rng, id, { table: fact.b <= 10 ? fact.b : fact.a, other: fact.b <= 10 ? fact.a : fact.b }, 'number');
}
