// Worlds 9–10 (Kaur 16.12: harder stages for Kiur after the dragon): written
// multiplication of two- and three-digit numbers, three-digit division with a
// zero in the answer, division with a remainder, tens times tens, comparing
// expressions, "work backwards" equations and many kinds of word problems
// (price, speed, "how many times more", remainders, three steps). The word
// problems are short and plain on purpose: Kiur finds long texts hard, so every
// sentence says one thing. All numbers in a text are 2 or more, so every noun
// after a number is in the partitive singular ("3 pirukat").

import { randomInt, shuffleWithRng, type RNG } from '@/lib/random';
import { DIVIDE, TIMES } from '@/lib/korrutusmang/signs';
import { numberOptions, pick } from '@/lib/korrutusmang/options';
import type { KmQuestion } from '@/lib/korrutusmang/types';

type Input = 'choice' | 'number';

function times(a: number | string, b: number | string) {
  return `${a} ${TIMES} ${b}`;
}

function choices(rng: RNG, input: Input, answer: number, near: number[]): string[] {
  return input === 'choice' ? numberOptions(rng, answer, near) : [];
}

// 238 → [200, 30, 8]; parts that are zero are left out (305 → [300, 5]).
export function placeParts(value: number): number[] {
  const parts: number[] = [];
  let unit = 1;
  let rest = value;
  while (rest > 0) {
    const digit = rest % 10;
    if (digit > 0) parts.unshift(digit * unit);
    rest = Math.floor(rest / 10);
    unit *= 10;
  }
  return parts;
}

/* ------------------------------------------------- written multiplication */

// The number to multiply: two digits (23–98, never round) or three digits,
// sometimes with a zero inside or at the end (305, 280), which is where
// fourth-graders slip most.
function multiplicand(rng: RNG, digits: 2 | 3): number {
  if (digits === 2) {
    let value = randomInt(rng, 23, 98);
    if (value % 10 === 0) value += 3;
    return value;
  }
  const shape = randomInt(rng, 0, 3);
  const hundreds = randomInt(rng, 1, 4);
  if (shape === 0) return hundreds * 100 + randomInt(rng, 1, 9);
  if (shape === 1) return hundreds * 100 + randomInt(rng, 1, 9) * 10;
  let value = hundreds * 100 + randomInt(rng, 11, 99);
  if (value % 10 === 0) value += 1;
  return value;
}

// "47 × 6 = ?" or "238 × 4 = ?" — split by place value, multiply each part.
export function columnTimes(rng: RNG, id: string, input: Input, digits: 2 | 3): KmQuestion {
  const big = multiplicand(rng, digits);
  const small = randomInt(rng, 3, 9);
  const product = big * small;
  const parts = placeParts(big);
  const partProducts = parts.map((part) => part * small);
  const ones = big % 10;
  return {
    id,
    prompt: `${rng() < 0.75 ? times(big, small) : times(small, big)} = ?`,
    input,
    options: choices(rng, input, product, [product - ones * small + ((ones * small) % 10), product + 10, product - 100]),
    answer: String(product),
    explanation: {
      what: `Jaota arv ${big} osadeks: ${parts.join(' + ')}.`,
      how: `${parts.map((part, index) => `${times(part, small)} = ${partProducts[index]}`).join(', ')}. Kokku ${partProducts.join(' + ')} = ${product}.`,
      why: 'Iga osa korrutame eraldi ja liidame tulemused kokku. Nii ei lähe ükski kümme ega sada kaduma.'
    }
  };
}

// "30 × 40 = ?" or "2400 : 60 = ?" — a table fact with zeros on both numbers.
export function tensByTens(rng: RNG, id: string, input: Input): KmQuestion {
  const a = randomInt(rng, 2, 9);
  const b = randomInt(rng, 2, 9);
  const fact = a * b;
  const product = fact * 100;
  if (rng() < 0.55) {
    return {
      id,
      prompt: `${times(a * 10, b * 10)} = ?`,
      input,
      options: choices(rng, input, product, [fact * 10, product * 10, product + 100]),
      answer: String(product),
      fact: { a: Math.min(a, b), b: Math.max(a, b), op: 'mul' },
      explanation: {
        what: `${a * 10} on ${a} kümmet ja ${b * 10} on ${b} kümmet.`,
        how: `${times(a, b)} = ${fact}. Mõlemas arvus on üks null, kokku kaks nulli: ${product}.`,
        why: 'Korruta ilma nullideta ja lisa lõppu kõik nullid, mis teguritel olid.'
      }
    };
  }
  return {
    id,
    prompt: `${product} ${DIVIDE} ${a * 10} = ?`,
    input,
    options: choices(rng, input, b * 10, [b, b * 100, b * 10 + 10]),
    answer: String(b * 10),
    explanation: {
      what: `Mitu korda mahub ${a * 10} arvu ${product} sisse?`,
      how: `Kontrolli korrutamisega: ${times(a * 10, b * 10)} = ${product}. Seega ${product} ${DIVIDE} ${a * 10} = ${b * 10}.`,
      why: 'Jagamise vastuse leiad, kui mõtled, mis arvuga jagajat korrutada.'
    }
  };
}

/* ------------------------------------------------------ written division */

// The answer of a three-digit division. A third of the time it has a zero in
// it (104, 180, 210): forgetting that zero is the most common slip.
function quotientFor(rng: RNG, divisor: number): number {
  const low = Math.ceil(100 / divisor);
  const high = Math.floor(999 / divisor);
  if (rng() < 0.35) {
    const withZero: number[] = [];
    for (let value = low; value <= high; value += 1) if (value >= 100 && String(value).includes('0')) withZero.push(value);
    if (withZero.length > 0) return pick(rng, withZero);
  }
  return randomInt(rng, low, high);
}

// "852 : 4 = ?" — split the number into parts that are easy to divide.
export function longDivide(rng: RNG, id: string, input: Input): KmQuestion {
  const divisor = randomInt(rng, 2, 9);
  const answer = quotientFor(rng, divisor);
  const dividend = answer * divisor;
  const answerParts = placeParts(answer);
  const dividendParts = answerParts.map((part) => part * divisor);
  const noZeros = Number(String(answer).replace(/0/g, ''));
  const options = choices(rng, input, answer, [noZeros, answer + 10, answer - 1]);
  if (answerParts.length === 1) {
    // 480 : 6 — the answer is one digit with zeros (80): a table fact.
    const digit = Number(String(answer).replace(/0/g, ''));
    return {
      id,
      prompt: `${dividend} ${DIVIDE} ${divisor} = ?`,
      input,
      options,
      answer: String(answer),
      explanation: {
        what: `Mitu korda mahub ${divisor} arvu ${dividend} sisse?`,
        how: `${times(digit, divisor)} = ${digit * divisor}, seega ${times(answer, divisor)} = ${dividend}. Vastus on ${answer}.`,
        why: 'Jaga ilma nullideta ja pane nullid vastuse lõppu tagasi.'
      }
    };
  }
  return {
    id,
    prompt: `${dividend} ${DIVIDE} ${divisor} = ?`,
    input,
    options,
    answer: String(answer),
    explanation: {
      what: `Jaota arv ${dividend} osadeks, mida on kerge jagada: ${dividendParts.join(' + ')}.`,
      how: `${dividendParts.map((part, index) => `${part} ${DIVIDE} ${divisor} = ${answerParts[index]}`).join(', ')}. Kokku ${answerParts.join(' + ')} = ${answer}.`,
      why: `Kontroll: ${times(answer, divisor)} = ${dividend}.`
    }
  };
}

/* ------------------------------------------------ division with remainder */

type Remainder = { divisor: number; quotient: number; rest: number; total: number };

function remainderNumbers(rng: RNG, maxQuotient = 9): Remainder {
  const divisor = randomInt(rng, 3, 9);
  const quotient = randomInt(rng, 2, maxQuotient);
  const rest = randomInt(rng, 1, divisor - 1);
  return { divisor, quotient, rest, total: divisor * quotient + rest };
}

function withRemainder(quotient: number, rest: number) {
  return `${quotient} (jääk ${rest})`;
}

function remainderExplanation({ divisor, quotient, rest, total }: Remainder) {
  return {
    what: `Mitu korda mahub ${divisor} täielikult arvu ${total} sisse?`,
    how: `${times(quotient, divisor)} = ${quotient * divisor}, aga ${times(quotient + 1, divisor)} = ${(quotient + 1) * divisor} on juba liiga palju. Üle jääb ${total} − ${quotient * divisor} = ${rest}.`,
    why: `Jääk on alati jagajast väiksem. Kontroll: ${times(quotient, divisor)} + ${rest} = ${total}.`
  };
}

// "29 : 4 = ?" with answers like "7 (jääk 1)", or with one blank to type.
export function remainderDivide(rng: RNG, id: string, input: Input): KmQuestion {
  const numbers = remainderNumbers(rng);
  const { divisor, quotient, rest, total } = numbers;
  const explanation = remainderExplanation(numbers);
  if (input === 'choice') {
    const right = withRemainder(quotient, rest);
    const wrong = [
      withRemainder(quotient - 1, rest + divisor),
      withRemainder(quotient + 1, rest),
      withRemainder(quotient, rest === 1 ? 2 : rest - 1)
    ].filter((option) => option !== right);
    return {
      id,
      prompt: `${total} ${DIVIDE} ${divisor} = ?`,
      input,
      options: shuffleWithRng(rng, [right, ...wrong.slice(0, 2)]),
      answer: right,
      explanation
    };
  }
  if (rng() < 0.5) {
    return { id, prompt: `${total} ${DIVIDE} ${divisor} = ${quotient} (jääk ?)`, input, options: [], answer: String(rest), explanation };
  }
  return { id, prompt: `${total} ${DIVIDE} ${divisor} = ? (jääk ${rest})`, input, options: [], answer: String(quotient), explanation };
}

// Word problems where something is left over. The question decides what the
// answer is: the full parts, the parts plus one more for the rest, or the rest.
export function remainderStory(rng: RNG, id: string, input: Input): KmQuestion {
  const numbers = remainderNumbers(rng);
  const { divisor, quotient, rest, total } = numbers;
  const base = remainderExplanation(numbers);
  const division = `${total} ${DIVIDE} ${divisor} = ${withRemainder(quotient, rest)}`;
  const shape = randomInt(rng, 0, 3);
  if (shape === 0) {
    const answer = quotient + 1;
    return {
      id,
      prompt: `Paati mahub korraga ${divisor} last. Üle jõe tahab sõita ${total} last. Mitu sõitu peab paat tegema, et kõik lapsed üle jõe saaksid?`,
      input,
      options: choices(rng, input, answer, [quotient, rest, answer + 1]),
      answer: String(answer),
      explanation: {
        what: `Jaga lapsed paadi kaupa: ${division}.`,
        how: `${quotient} sõiduga saab üle ${quotient * divisor} last. Kaldale jääks veel ${rest}, ${rest === 1 ? 'tema' : 'nende'} jaoks on vaja veel üks sõit: ${quotient} + 1 = ${answer}.`,
        why: 'Kedagi ei tohi kaldale jätta, seega ka pooltühi paat peab sõitma.'
      }
    };
  }
  if (shape === 1) {
    return {
      id,
      prompt: `Ühe koogi jaoks on vaja ${divisor} muna. Kokal on ${total} muna. Mitu kooki saab kokk küpsetada?`,
      input,
      options: choices(rng, input, quotient, [quotient + 1, rest, total - divisor]),
      answer: String(quotient),
      explanation: {
        what: `Mitu korda mahub ${divisor} muna ${total} muna sisse? ${division}.`,
        how: `Munadest jätkub ${quotient} koogi jaoks. Üle jääb ${rest} muna, aga ${rest === 1 ? 'sellest' : 'nendest'} uut kooki ei saa.`,
        why: 'Pooliku koogi jaoks ei piisa: loeme ainult terveid kooke.'
      }
    };
  }
  if (shape === 2) {
    return {
      id,
      prompt: `Vanaema jagas ${total} kommi ${divisor} lapse vahel. Igaüks sai sama palju ja nii palju kui võimalik. Mitu kommi jäi üle?`,
      input,
      options: choices(rng, input, rest, [quotient, rest + 1, divisor - rest]),
      answer: String(rest),
      explanation: {
        what: `Jaga kommid lastele: ${division}.`,
        how: `Iga laps sai ${quotient} kommi, kokku ${times(quotient, divisor)} = ${quotient * divisor}. Üle jäi ${total} − ${quotient * divisor} = ${rest}.`,
        why: base.why
      }
    };
  }
  return {
    id,
    prompt: `Ühte karpi mahub ${divisor} küpsist. Pagaril on ${total} küpsist. Mitu karpi saab täis?`,
    input,
    options: choices(rng, input, quotient, [quotient + 1, rest, divisor]),
    answer: String(quotient),
    explanation: {
      what: `Mitu korda mahub ${divisor} arvu ${total} sisse? ${division}.`,
      how: `Täis saab ${quotient} karpi. Viimasesse karpi jääks ainult ${rest}, see ei ole täis.`,
      why: 'Küsitakse täis karpe, seega jääk vastusesse ei lähe.'
    }
  };
}

/* ------------------------------------------------- comparing expressions */

const COMPARE_OPTIONS = ['<', '=', '>'];
// Two no-break spaces each side, so the gap for the sign stays visible.
export const COMPARE_GAP = '\u00a0\u00a0';

// Pairs of table facts with the same answer, so "=" really comes up.
const EQUAL_PAIRS: Array<[[number, number], [number, number]]> = [
  [[4, 6], [3, 8]], [[2, 9], [3, 6]], [[3, 4], [2, 6]], [[4, 9], [6, 6]], [[2, 8], [4, 4]],
  [[3, 10], [5, 6]], [[4, 10], [5, 8]], [[2, 10], [4, 5]], [[6, 8], [4, 12]], [[3, 8], [6, 4]]
];

// "7 × 8 ? 6 × 9" — tap <, = or >.
export function compareExpressions(rng: RNG, id: string): KmQuestion {
  let left: [number, number];
  let right: [number, number];
  if (rng() < 0.25) {
    [left, right] = pick(rng, EQUAL_PAIRS);
  } else {
    left = [randomInt(rng, 3, 9), randomInt(rng, 3, 9)];
    do right = [randomInt(rng, 3, 9), randomInt(rng, 3, 9)];
    while (right[0] * right[1] === left[0] * left[1]);
  }
  if (rng() < 0.5) [left, right] = [right, left];
  const l = left[0] * left[1];
  const r = right[0] * right[1];
  const sign = l < r ? '<' : l > r ? '>' : '=';
  const words = sign === '<' ? `${l} on väiksem kui ${r}` : sign === '>' ? `${l} on suurem kui ${r}` : 'mõlemad on võrdsed';
  return {
    id,
    prompt: `${times(left[0], left[1])}${COMPARE_GAP}?${COMPARE_GAP}${times(right[0], right[1])}`,
    input: 'choice',
    options: COMPARE_OPTIONS,
    answer: sign,
    explanation: {
      what: 'Arvuta mõlemad pooled välja ja võrdle vastuseid.',
      how: `${times(left[0], left[1])} = ${l} ja ${times(right[0], right[1])} = ${r}. ${words[0].toUpperCase()}${words.slice(1)}, seega ${times(left[0], left[1])} ${sign} ${times(right[0], right[1])}.`,
      why: sign === '=' ? 'Kui mõlemal pool on sama vastus, paneme vahele võrdusmärgi.' : 'Märgi terav ots näitab alati väiksema arvu poole.'
    }
  };
}

/* ------------------------------------------------------------- equations */

// "? × 6 + 4 = 40" — undo the steps from the end.
export function workBackwards(rng: RNG, id: string): KmQuestion {
  const x = randomInt(rng, 2, 9);
  const a = randomInt(rng, 2, 9);
  const b = randomInt(rng, 2, 20);
  const shape = randomInt(rng, 0, 2);
  if (shape === 0) {
    const c = x * a + b;
    return {
      id,
      prompt: `? ${TIMES} ${a} + ${b} = ${c}`,
      input: 'number',
      options: [],
      answer: String(x),
      explanation: {
        what: `Mõtle tagurpidi: enne ${b} liitmist pidi olema ${c} − ${b} = ${c - b}.`,
        how: `Nüüd ? ${TIMES} ${a} = ${c - b}, seega ? = ${c - b} ${DIVIDE} ${a} = ${x}.`,
        why: `Kontroll: ${times(x, a)} + ${b} = ${c}.`
      }
    };
  }
  if (shape === 1) {
    const product = x * a;
    const minus = randomInt(rng, 1, product - 1);
    const c = product - minus;
    return {
      id,
      prompt: `${a} ${TIMES} ? − ${minus} = ${c}`,
      input: 'number',
      options: [],
      answer: String(x),
      explanation: {
        what: `Mõtle tagurpidi: enne ${minus} lahutamist pidi olema ${c} + ${minus} = ${product}.`,
        how: `Nüüd ${a} ${TIMES} ? = ${product}, seega ? = ${product} ${DIVIDE} ${a} = ${x}.`,
        why: `Kontroll: ${times(a, x)} − ${minus} = ${c}.`
      }
    };
  }
  const dividend = x * a;
  const c = x + b;
  return {
    id,
    prompt: `? ${DIVIDE} ${a} + ${b} = ${c}`,
    input: 'number',
    options: [],
    answer: String(dividend),
    explanation: {
      what: `Mõtle tagurpidi: enne ${b} liitmist pidi olema ${c} − ${b} = ${x}.`,
      how: `Nüüd ? ${DIVIDE} ${a} = ${x}, seega ? = ${times(x, a)} = ${dividend}.`,
      why: `Kontroll: ${dividend} ${DIVIDE} ${a} + ${b} = ${c}.`
    }
  };
}

/* ---------------------------------------------------------- word problems */

// Things to buy: nominative ("üks pirukas"), partitive after a number
// ("3 pirukat") and genitive ("4 piruka eest").
type Item = { one: string; many: string; of: string; all: string };
const ITEMS: Item[] = [
  { one: 'pirukas', many: 'pirukat', of: 'piruka', all: 'pirukad' },
  { one: 'raamat', many: 'raamatut', of: 'raamatu', all: 'raamatud' },
  { one: 'pall', many: 'palli', of: 'palli', all: 'pallid' },
  { one: 'pilet', many: 'piletit', of: 'pileti', all: 'piletid' },
  { one: 'pliiats', many: 'pliiatsit', of: 'pliiatsi', all: 'pliiatsid' },
  { one: 'kaart', many: 'kaarti', of: 'kaardi', all: 'kaardid' }
];
// Who buys: nominative and adessive ("Rebasel on 30 eurot").
// Dearer things for the bigger prices (12–29 or 20–90 eurot).
const DEAR_ITEMS: Item[] = [
  { one: 'kelk', many: 'kelku', of: 'kelgu', all: 'kelgud' },
  { one: 'telk', many: 'telki', of: 'telgi', all: 'telgid' },
  { one: 'mänguauto', many: 'mänguautot', of: 'mänguauto', all: 'mänguautod' },
  { one: 'seljakott', many: 'seljakotti', of: 'seljakoti', all: 'seljakotid' }
];
const BUYERS: Array<{ name: string; has: string }> = [
  { name: 'Rebane', has: 'Rebasel' },
  { name: 'Jänes', has: 'Jänesel' },
  { name: 'Päkapikk', has: 'Päkapikul' },
  { name: 'Siil', has: 'Siilil' }
];

// Price, quantity and total: find the total, the price of one or how many.
export function priceStory(rng: RNG, id: string, input: Input, big = false): KmQuestion {
  const item = pick(rng, big ? DEAR_ITEMS : ITEMS);
  const buyer = pick(rng, BUYERS);
  const price = big ? (rng() < 0.5 ? randomInt(rng, 12, 29) : randomInt(rng, 2, 9) * 10) : randomInt(rng, 2, 9);
  const count = randomInt(rng, 2, 9);
  const total = price * count;
  const shape = randomInt(rng, 0, 2);
  const fact = price <= 10 ? { a: Math.min(price, count), b: Math.max(price, count), op: 'mul' as const } : undefined;
  if (shape === 0) {
    return {
      id,
      prompt: `Üks ${item.one} maksab ${price} eurot. ${buyer.name} ostab ${count} ${item.many}. Mitu eurot ta maksab?`,
      input,
      options: choices(rng, input, total, [price + count, total + price, total - price]),
      answer: String(total),
      fact,
      explanation: {
        what: `${count} ${item.many}, igaüks ${price} eurot: ${times(count, price)}.`,
        how: `${times(count, price)} = ${total} eurot.`,
        why: 'Kui kõik asjad maksavad sama palju, korruta ühe asja hind asjade arvuga.'
      }
    };
  }
  if (shape === 1) {
    return {
      id,
      prompt: `${buyer.name} maksis ${count} ${item.of} eest ${total} eurot. Kõik ${item.all} maksid sama palju. Mitu eurot maksis üks ${item.one}?`,
      input,
      options: choices(rng, input, price, [count, price + 1, total - count]),
      answer: String(price),
      fact: fact ? { a: total, b: count, op: 'div' } : undefined,
      explanation: {
        what: `${total} eurot jaguneb ${count} võrdseks osaks: ${total} ${DIVIDE} ${count}.`,
        how: `${total} ${DIVIDE} ${count} = ${price}. Kontroll: ${times(count, price)} = ${total}.`,
        why: 'Ühe asja hinna leiad, kui jagad kogu raha asjade arvuga.'
      }
    };
  }
  return {
    id,
    prompt: `Üks ${item.one} maksab ${price} eurot. ${buyer.has} on ${total} eurot. Mitu ${item.many} saab ta osta?`,
    input,
    options: choices(rng, input, count, [price, count + 1, count - 1]),
    answer: String(count),
    fact: fact ? { a: total, b: price, op: 'div' } : undefined,
    explanation: {
      what: `Mitu korda mahub ${price} eurot ${total} euro sisse? ${total} ${DIVIDE} ${price}.`,
      how: `${total} ${DIVIDE} ${price} = ${count}. Kontroll: ${times(count, price)} = ${total}.`,
      why: 'Kui tead ühe asja hinda ja kogu raha, leiad asjade arvu jagamisega.'
    }
  };
}

// "Mitu korda rohkem?" against "Mitu rohkem?" — read the question carefully.
const COUNTED: Array<{ many: string; plural: string }> = [
  { many: 'marja', plural: 'marju' },
  { many: 'seent', plural: 'seeni' },
  { many: 'käbi', plural: 'käbisid' },
  { many: 'pähklit', plural: 'pähkleid' }
];

export function timesOrMore(rng: RNG, id: string, input: Input): KmQuestion {
  const thing = pick(rng, COUNTED);
  const small = randomInt(rng, 2, 9);
  const k = randomInt(rng, 2, 9);
  const big = small * k;
  if (rng() < 0.6) {
    return {
      id,
      prompt: `Karul on ${big} ${thing.many}. Oraval on ${small} ${thing.many}. Mitu korda rohkem ${thing.plural} on karul kui oraval?`,
      input,
      options: choices(rng, input, k, [big - small, k + 1, small]),
      answer: String(k),
      fact: { a: big, b: small, op: 'div' },
      explanation: {
        what: `„Mitu korda rohkem?” küsib, mitu korda mahub ${small} arvu ${big} sisse.`,
        how: `${big} ${DIVIDE} ${small} = ${k}. Kontroll: ${times(small, k)} = ${big}.`,
        why: `„Mitu korda?” lahendame jagamisega. Kui küsitaks „mitu rohkem?”, oleks vastus ${big} − ${small} = ${big - small}.`
      }
    };
  }
  return {
    id,
    prompt: `Karul on ${big} ${thing.many}. Oraval on ${small} ${thing.many}. Mitu ${thing.many} rohkem on karul kui oraval?`,
    input,
    options: choices(rng, input, big - small, [k, big + small, big - small + 1]),
    answer: String(big - small),
    explanation: {
      what: '„Mitu rohkem?” küsib vahet: kui palju on karul rohkem kui oraval.',
      how: `${big} − ${small} = ${big - small}.`,
      why: `Siin pole sõna „korda”, seega lahutame. „Mitu korda rohkem?” oleks ${big} ${DIVIDE} ${small} = ${k}.`
    }
  };
}

// Speed, time and way: the flying carpet keeps the same speed all the time.
export function speedStory(rng: RNG, id: string, input: Input): KmQuestion {
  const speed = rng() < 0.6 ? randomInt(rng, 4, 9) : randomInt(rng, 2, 6) * 10;
  const hours = randomInt(rng, 2, 9);
  const way = speed * hours;
  const shape = randomInt(rng, 0, 2);
  const fact = speed <= 10 ? { a: Math.min(speed, hours), b: Math.max(speed, hours), op: 'mul' as const } : undefined;
  if (shape === 0) {
    return {
      id,
      prompt: `Lendav vaip lendab ühe tunniga ${speed} kilomeetrit. Mitu kilomeetrit lendab see ${hours} tunniga?`,
      input,
      options: choices(rng, input, way, [speed + hours, way + speed, way - speed]),
      answer: String(way),
      fact,
      explanation: {
        what: `Igal tunnil ${speed} kilomeetrit, kokku ${hours} tundi: ${times(hours, speed)}.`,
        how: `${times(hours, speed)} = ${way} kilomeetrit.`,
        why: 'Kui igal tunnil läbitakse sama palju, korruta ühe tunni teepikkus tundide arvuga.'
      }
    };
  }
  if (shape === 1) {
    return {
      id,
      prompt: `Lendav vaip lendab ühe tunniga ${speed} kilomeetrit. Mitu tundi kulub vaibal, et lennata ${way} kilomeetrit?`,
      input,
      options: choices(rng, input, hours, [hours + 1, hours - 1, speed]),
      answer: String(hours),
      fact: fact ? { a: way, b: speed, op: 'div' } : undefined,
      explanation: {
        what: `Mitu korda mahub ${speed} kilomeetrit ${way} kilomeetri sisse? ${way} ${DIVIDE} ${speed}.`,
        how: `${way} ${DIVIDE} ${speed} = ${hours} tundi. Kontroll: ${times(hours, speed)} = ${way}.`,
        why: 'Tundide arvu leiad, kui jagad kogu tee ühe tunni teega.'
      }
    };
  }
  return {
    id,
    prompt: `Lendav vaip lendas ${hours} tunniga ${way} kilomeetrit. Igal tunnil lendas see sama palju. Mitu kilomeetrit lendas vaip ühe tunniga?`,
    input,
    options: choices(rng, input, speed, [hours, speed + 1, way - hours]),
    answer: String(speed),
    fact: fact ? { a: way, b: hours, op: 'div' } : undefined,
    explanation: {
      what: `${way} kilomeetrit jaguneb ${hours} võrdseks osaks: ${way} ${DIVIDE} ${hours}.`,
      how: `${way} ${DIVIDE} ${hours} = ${speed}. Kontroll: ${times(hours, speed)} = ${way}.`,
      why: 'Ühe tunni tee leiad, kui jagad kogu tee tundide arvuga.'
    }
  };
}

// Three steps: two purchases and the change, or baking, selling and sharing.
export function threeSteps(rng: RNG, id: string, input: Input): KmQuestion {
  if (rng() < 0.5) {
    const [first, second] = shuffleWithRng(rng, ITEMS).slice(0, 2);
    const n1 = randomInt(rng, 2, 5);
    const p1 = randomInt(rng, 2, 9);
    const n2 = randomInt(rng, 2, 5);
    const p2 = randomInt(rng, 2, 9);
    const cost1 = n1 * p1;
    const cost2 = n2 * p2;
    const total = cost1 + cost2;
    const paid = total <= 40 ? 50 : 100;
    const change = paid - total;
    return {
      id,
      prompt: `Rebane ostis ${n1} ${first.many} hinnaga ${p1} eurot tükk ja ${n2} ${second.many} hinnaga ${p2} eurot tükk. Ta andis müüjale ${paid} eurot. Mitu eurot sai ta tagasi?`,
      input,
      options: choices(rng, input, change, [total, paid - cost1, change + 10]),
      answer: String(change),
      explanation: {
        what: 'Kolm sammu: leia kummagi ostu hind, liida need kokku ja lahuta antud rahast.',
        how: `${times(n1, p1)} = ${cost1} ja ${times(n2, p2)} = ${cost2}. Kokku ${cost1} + ${cost2} = ${total}. Tagasi ${paid} − ${total} = ${change} eurot.`,
        why: 'Pika ülesande puhul tee üks samm korraga ja kirjuta iga vahevastus üles.'
      }
    };
  }
  const trays = randomInt(rng, 3, 6);
  const perTray = randomInt(rng, 4, 9);
  const baked = trays * perTray;
  const baskets = randomInt(rng, 2, Math.min(6, Math.floor((baked - 2) / 2)));
  const each = randomInt(rng, 2, Math.floor((baked - 2) / baskets));
  const sold = baked - baskets * each;
  return {
    id,
    prompt: `Pagar küpsetas ${trays} plaati pirukaid, igal plaadil ${perTray} pirukat. Ta müüs ${sold} pirukat. Ülejäänud pirukad pani ta võrdselt ${baskets} korvi. Mitu pirukat on igas korvis?`,
    input,
    options: choices(rng, input, each, [each + 1, baked - sold, each - 1]),
    answer: String(each),
    explanation: {
      what: 'Kolm sammu: leia, mitu pirukat küpsetati, mitu jäi alles ja kui palju läks igasse korvi.',
      how: `${times(trays, perTray)} = ${baked}. Siis ${baked} − ${sold} = ${baked - sold}. Lõpuks ${baked - sold} ${DIVIDE} ${baskets} = ${each}.`,
      why: 'Pika ülesande puhul tee üks samm korraga ja kirjuta iga vahevastus üles.'
    }
  };
}
