// Worlds 6–8 (Kiur's fourth-grade range): big numbers (×10, ×100, ×1000 and
// back), splitting a two-digit number to multiply or divide it, word problems
// with both operations, "times more / times less", two-step problems and the
// order of operations. Questions here carry a `fact` only when they practise a
// plain table fact, so the mastery grid (1–10) stays about the tables.

import { randomInt, shuffleWithRng, type RNG } from '@/lib/random';
import { DIVIDE, TIMES } from '@/lib/korrutusmang/signs';
import { numberOptions } from '@/lib/korrutusmang/facts';
import type { KmQuestion } from '@/lib/korrutusmang/types';

export type Power = 10 | 100 | 1000;

const ZEROS: Record<Power, { count: string; with: string; by: string }> = {
  10: { count: 'üks null', with: 'kümnega', by: 'kümnega' },
  100: { count: 'kaks nulli', with: 'sajaga', by: 'sajaga' },
  1000: { count: 'kolm nulli', with: 'tuhandega', by: 'tuhandega' }
};

function pick<T>(rng: RNG, items: readonly T[]): T {
  return items[randomInt(rng, 0, items.length - 1)];
}

function times(a: number | string, b: number | string) {
  return `${a} ${TIMES} ${b}`;
}

function choices(rng: RNG, input: 'choice' | 'number', answer: number, near: number[]): string[] {
  return input === 'choice' ? numberOptions(rng, answer, near) : [];
}

// The number being multiplied by 10, 100 or 1000. Bigger powers get smaller
// numbers, so the answer stays at most six digits (145 × 1000 = 145000).
function baseFor(rng: RNG, power: Power): number {
  if (power === 10) return rng() < 0.5 ? randomInt(rng, 2, 99) : randomInt(rng, 101, 999);
  if (power === 100) return rng() < 0.6 ? randomInt(rng, 2, 99) : randomInt(rng, 101, 450);
  return rng() < 0.7 ? randomInt(rng, 2, 99) : randomInt(rng, 101, 250);
}

// "145 × 10 = ?"
export function timesPower(rng: RNG, id: string, power: Power, input: 'choice' | 'number'): KmQuestion {
  const base = baseFor(rng, power);
  const product = base * power;
  const baseFirst = rng() < 0.7;
  const z = ZEROS[power];
  return {
    id,
    prompt: `${baseFirst ? times(base, power) : times(power, base)} = ?`,
    input,
    options: choices(rng, input, product, [product * 10, Math.floor(product / 10), base + power]),
    answer: String(product),
    explanation: {
      what: `${times(base, power)} tähendab arvu ${base} ${z.with} korrutamist.`,
      how: `Kirjuta arv ${base} ja lisa lõppu ${z.count}: ${product}.`,
      why: `${z.with[0].toUpperCase()}${z.with.slice(1)} korrutades liigub iga number ${power === 10 ? 'ühe' : power === 100 ? 'kahe' : 'kolme'} koha võrra vasakule ja tühjad kohad täituvad nullidega.`
    }
  };
}

// "3600 : 100 = ?"
export function dividePower(rng: RNG, id: string, power: Power, input: 'choice' | 'number'): KmQuestion {
  const answer = baseFor(rng, power);
  const dividend = answer * power;
  const z = ZEROS[power];
  return {
    id,
    prompt: `${dividend} ${DIVIDE} ${power} = ?`,
    input,
    options: choices(rng, input, answer, [answer * 10, dividend / 10, Math.max(1, Math.floor(answer / 10))]),
    answer: String(answer),
    explanation: {
      what: `Mitu korda mahub ${power} arvu ${dividend} sisse?`,
      how: `Kustuta arvu ${dividend} lõpust ${z.count}: ${answer}. Kontroll: ${times(answer, power)} = ${dividend}.`,
      why: `Jagamine on korrutamise vastand: ${z.by} korrutades lisame nullid, jagades võtame need ära.`
    }
  };
}

// "? × 100 = 4500", "3600 : ? = 36" or "? : 10 = 45".
export function missingPower(rng: RNG, id: string, power: Power, input: 'choice' | 'number'): KmQuestion {
  const base = baseFor(rng, power);
  const product = base * power;
  const shape = randomInt(rng, 0, 2);
  const z = ZEROS[power];
  if (shape === 0) {
    return {
      id,
      prompt: `? ${TIMES} ${power} = ${product}`,
      input,
      options: choices(rng, input, base, [base * 10, Math.max(1, Math.floor(base / 10)), base + 1]),
      answer: String(base),
      explanation: {
        what: `Otsime arvu, mis ${z.with} korrutatuna annab ${product}.`,
        how: `Jaga: ${product} ${DIVIDE} ${power} = ${base}. Kontroll: ${times(base, power)} = ${product}.`,
        why: 'Puuduva teguri leiame jagamisega.'
      }
    };
  }
  if (shape === 1) {
    return {
      id,
      prompt: `${product} ${DIVIDE} ? = ${base}`,
      input,
      options: input === 'choice' ? shuffleWithRng(rng, ['10', '100', '1000']) : [],
      answer: String(power),
      explanation: {
        what: `Millega tuleb arvu ${product} jagada, et saada ${base}?`,
        how: `Arvu ${product} lõpust kadus ${z.count}, seega jagati arvuga ${power}.`,
        why: `Kontroll: ${times(base, power)} = ${product}.`
      }
    };
  }
  return {
    id,
    prompt: `? ${DIVIDE} ${power} = ${base}`,
    input,
    options: choices(rng, input, product, [product * 10, Math.floor(product / 10), base + power]),
    answer: String(product),
    explanation: {
      what: `Mis arv jagatuna arvuga ${power} annab ${base}?`,
      how: `Korruta: ${times(base, power)} = ${product}.`,
      why: 'Jagatava saame tagasi, kui korrutame vastuse jagajaga.'
    }
  };
}

// "30 × 4 = ?" or "6 × 200 = ?" — a table fact with tens or hundreds.
export function roundTimes(rng: RNG, id: string, input: 'choice' | 'number', powers: Array<10 | 100> = [10, 100]): KmQuestion {
  const digit = randomInt(rng, 2, 9);
  const other = randomInt(rng, 2, 9);
  const power = pick(rng, powers);
  const round = digit * power;
  const fact = digit * other;
  const product = round * other;
  const roundFirst = rng() < 0.5;
  const unit = power === 10 ? 'kümmet' : 'sadat';
  return {
    id,
    prompt: `${roundFirst ? times(round, other) : times(other, round)} = ?`,
    input,
    options: choices(rng, input, product, [fact, product * 10, product + round]),
    answer: String(product),
    explanation: {
      what: `${round} on ${digit} ${unit}.`,
      how: `${times(digit, other)} = ${fact}, seega ${times(round, other)} = ${fact} ${unit} = ${product}.`,
      why: 'Korruta kõigepealt ilma nullideta ja lisa nullid lõppu tagasi.'
    }
  };
}

// "23 × 4 = ?" — split the two-digit number into tens and ones.
export function splitTimes(rng: RNG, id: string, input: 'choice' | 'number', max = 49): KmQuestion {
  let big = randomInt(rng, 12, max);
  if (big % 10 === 0) big += 1;
  const small = randomInt(rng, 2, 9);
  const tens = big - (big % 10);
  const ones = big % 10;
  const product = big * small;
  return {
    id,
    prompt: `${rng() < 0.7 ? times(big, small) : times(small, big)} = ?`,
    input,
    options: choices(rng, input, product, [tens * small, product + 10, product - small]),
    answer: String(product),
    explanation: {
      what: `Jaota arv ${big} kaheks osaks: ${tens} ja ${ones}.`,
      how: `${times(tens, small)} = ${tens * small} ja ${times(ones, small)} = ${ones * small}. Kokku ${tens * small} + ${ones * small} = ${product}.`,
      why: 'Iga osa korrutame eraldi ja liidame tulemused kokku. Nii saab suure tehte teha peast.'
    }
  };
}

// "84 : 4 = ?" — a two-digit number divided by a one-digit number, with an
// answer above 10, solved by splitting off the tens.
export function splitDivide(rng: RNG, id: string, input: 'choice' | 'number'): KmQuestion {
  const divisor = randomInt(rng, 2, 9);
  const maxAnswer = Math.floor(99 / divisor);
  const answer = randomInt(rng, 11, Math.max(11, maxAnswer));
  const dividend = answer * divisor;
  const tensAnswer = answer - (answer % 10);
  const firstPart = tensAnswer * divisor;
  const rest = dividend - firstPart;
  return {
    id,
    prompt: `${dividend} ${DIVIDE} ${divisor} = ?`,
    input,
    options: choices(rng, input, answer, [answer + 1, answer - 1, answer + 10]),
    answer: String(answer),
    explanation: {
      what: `Jaota arv ${dividend} osadeks, mida on kerge jagada: ${dividend} = ${firstPart} + ${rest}.`,
      how: `${firstPart} ${DIVIDE} ${divisor} = ${tensAnswer} ja ${rest} ${DIVIDE} ${divisor} = ${answer - tensAnswer}. Kokku ${tensAnswer} + ${answer - tensAnswer} = ${answer}.`,
      why: `Kontroll: ${times(answer, divisor)} = ${dividend}.`
    }
  };
}

/* -------------------------------------------------------- word problems */

// Sharing: "48 kuldmünti jagati võrdselt 6 päkapiku vahel. Mitu münti sai iga päkapikk?"
const SHARE_STORIES = [
  (total: number, parts: number) => `${total} kuldmünti jagati võrdselt ${parts} päkapiku vahel. Mitu münti sai iga päkapikk?`,
  (total: number, parts: number) => `Pagar küpsetas ${total} saia ja jagas need võrdselt ${parts} korvi peale. Mitu saia on igas korvis?`,
  (total: number, parts: number) => `Haldjas jagab ${total} kristalli võrdselt ${parts} sõbra vahel. Mitu kristalli saab iga sõber?`,
  (total: number, parts: number) => `Kuningas jagas ${total} hobust võrdselt ${parts} lossi vahel. Mitu hobust sai iga loss?`
];

// Grouping: "36 õuna pannakse korvidesse, igasse 4. Mitu korvi on vaja?"
const GROUP_STORIES = [
  (total: number, size: number) => `Vanaema korjas ${total} õuna. Igasse korvi mahub ${size} õuna. Mitu korvi on vaja?`,
  (total: number, size: number) => `${total} rüütlit rivistus ridadesse, igas reas ${size} rüütlit. Mitu rida tuli?`,
  (total: number, size: number) => `Kaupmees pakib ${total} küünalt kastidesse, igasse kasti ${size}. Mitu kasti saab täis?`,
  (total: number, size: number) => `Paadiga saab korraga üle jõe viia ${size} last. Teisele kaldale tahab ${total} last. Mitu korda peab paat sõitma?`
];

// Multiplying: "Ühes kotis on 8 kuldmünti. Mitu münti on 6 kotis?"
const TIMES_STORIES = [
  (groups: number, size: number) => `Ühes kotis on ${size} kuldmünti. Mitu münti on ${groups} kotis?`,
  (groups: number, size: number) => `Pagar küpsetab iga päev ${size} pirukat. Mitu pirukat küpsetab ta ${groups} päevaga?`,
  (groups: number, size: number) => `Lossis on ${groups} akent ja igas aknas on ${size} klaasi. Mitu klaasi on kokku?`,
  (groups: number, size: number) => `Lohe lendab ühe tunniga ${size} kilomeetrit. Mitu kilomeetrit lendab ta ${groups} tunniga?`
];

export function storyShare(rng: RNG, id: string, input: 'choice' | 'number'): KmQuestion {
  const parts = randomInt(rng, 2, 9);
  const each = randomInt(rng, 2, 10);
  const total = parts * each;
  return {
    id,
    prompt: pick(rng, SHARE_STORIES)(total, parts),
    input,
    options: choices(rng, input, each, [each + 1, each - 1, parts]),
    answer: String(each),
    fact: { a: total, b: parts, op: 'div' },
    explanation: {
      what: `${total} jagatakse ${parts} võrdseks osaks: ${total} ${DIVIDE} ${parts}.`,
      how: `Mõtle korrutamisele: ${times(each, parts)} = ${total}, seega ${total} ${DIVIDE} ${parts} = ${each}.`,
      why: 'Kui jagame võrdselt, saab igaüks sama palju.'
    }
  };
}

export function storyGroups(rng: RNG, id: string, input: 'choice' | 'number'): KmQuestion {
  const size = randomInt(rng, 2, 9);
  const count = randomInt(rng, 2, 10);
  const total = size * count;
  return {
    id,
    prompt: pick(rng, GROUP_STORIES)(total, size),
    input,
    options: choices(rng, input, count, [count + 1, count - 1, size]),
    answer: String(count),
    fact: { a: total, b: size, op: 'div' },
    explanation: {
      what: `Mitu korda mahub ${size} arvu ${total} sisse? See on ${total} ${DIVIDE} ${size}.`,
      how: `${times(count, size)} = ${total}, seega ${total} ${DIVIDE} ${size} = ${count}.`,
      why: 'Kui teame, kui suur on üks osa, leiame jagamisega osade arvu.'
    }
  };
}

// A story with bigger numbers: a table fact, a round number or a split.
export function storyTimes(rng: RNG, id: string, input: 'choice' | 'number', big = false): KmQuestion {
  const groups = randomInt(rng, 2, 9);
  const size = big ? (rng() < 0.5 ? randomInt(rng, 2, 9) * 10 : randomInt(rng, 12, 39)) : randomInt(rng, 2, 10);
  const product = groups * size;
  const tens = size - (size % 10);
  const ones = size % 10;
  const how = size <= 10
    ? `${times(groups, size)} = ${product}.`
    : ones === 0
      ? `${times(groups, size / 10)} = ${groups * size / 10}, lisa lõppu null: ${product}.`
      : `${times(groups, tens)} = ${groups * tens} ja ${times(groups, ones)} = ${groups * ones}. Kokku ${product}.`;
  return {
    id,
    prompt: pick(rng, TIMES_STORIES)(groups, size),
    input,
    options: choices(rng, input, product, [product + size, product - size, groups + size]),
    answer: String(product),
    fact: size <= 10 ? { a: Math.min(groups, size), b: Math.max(groups, size), op: 'mul' } : undefined,
    explanation: {
      what: `${groups} korda ${size}: ${times(groups, size)}.`,
      how,
      why: 'Kui igas osas on sama palju, leiame kogu hulga korrutamisega.'
    }
  };
}

// "Siilil on 4 õuna, karul 3 korda rohkem." / "... siilil 3 korda vähem."
export function storyTimesMore(rng: RNG, id: string, input: 'choice' | 'number'): KmQuestion {
  const small = randomInt(rng, 2, 10);
  const k = randomInt(rng, 2, 9);
  const big = small * k;
  if (rng() < 0.5) {
    return {
      id,
      prompt: `Siilil on ${small} õuna. Karul on ${k} korda rohkem. Mitu õuna on karul?`,
      input,
      options: choices(rng, input, big, [small + k, big + small, big - small]),
      answer: String(big),
      fact: { a: Math.min(small, k), b: Math.max(small, k), op: 'mul' },
      explanation: {
        what: `„${k} korda rohkem” tähendab, et karul on ${k} korda nii palju kui siilil.`,
        how: `${times(small, k)} = ${big}.`,
        why: `Ära liida! „${k} võrra rohkem” oleks ${small} + ${k}, aga „${k} korda rohkem” on korrutamine.`
      }
    };
  }
  return {
    id,
    prompt: `Karul on ${big} meepurki. Siilil on ${k} korda vähem. Mitu meepurki on siilil?`,
    input,
    options: choices(rng, input, small, [Math.max(0, big - k), small + 1, small - 1]),
    answer: String(small),
    fact: { a: big, b: k, op: 'div' },
    explanation: {
      what: `„${k} korda vähem” tähendab, et karu purgid jagatakse ${k} võrdseks osaks.`,
      how: `${big} ${DIVIDE} ${k} = ${small}.`,
      why: `Ära lahuta! „${k} võrra vähem” oleks ${big} − ${k}, aga „${k} korda vähem” on jagamine.`
    }
  };
}

// Two steps: multiply or divide first, then add or take away.
export function storyTwoSteps(rng: RNG, id: string, input: 'choice' | 'number'): KmQuestion {
  const shape = randomInt(rng, 0, 2);
  if (shape === 0) {
    const bags = randomInt(rng, 2, 9);
    const each = randomInt(rng, 3, 10);
    const all = bags * each;
    const gave = randomInt(rng, 1, all - 1);
    const left = all - gave;
    return {
      id,
      prompt: `Päkapikul oli ${bags} kotti, igas kotis ${each} kommi. Ta andis sõpradele ${gave} kommi. Mitu kommi jäi alles?`,
      input,
      options: choices(rng, input, left, [all, left + 1, left - 1]),
      answer: String(left),
      explanation: {
        what: 'Siin on kaks sammu: kõigepealt leia, mitu kommi oli kokku, siis lahuta ära antud kommid.',
        how: `${times(bags, each)} = ${all}. Siis ${all} − ${gave} = ${left}.`,
        why: 'Pikema ülesande jaoks tee esmalt üks samm ja kasuta selle vastust järgmises.'
      }
    };
  }
  if (shape === 1) {
    const bottles = randomInt(rng, 2, 9);
    const price = randomInt(rng, 2, 9);
    const spent = bottles * price;
    const had = spent + randomInt(rng, 1, 30);
    const left = had - spent;
    return {
      id,
      prompt: `Nõial oli ${had} münti. Ta ostis ${bottles} pudelit võlujooki, iga pudel maksis ${price} münti. Mitu münti jäi alles?`,
      input,
      options: choices(rng, input, left, [spent, left + price, left - 1]),
      answer: String(left),
      explanation: {
        what: 'Kaks sammu: kõigepealt leia, kui palju pudelid kokku maksid, siis lahuta see rahast.',
        how: `${times(bottles, price)} = ${spent}. Siis ${had} − ${spent} = ${left}.`,
        why: 'Pikema ülesande jaoks tee esmalt üks samm ja kasuta selle vastust järgmises.'
      }
    };
  }
  const baskets = randomInt(rng, 2, 9);
  const each = randomInt(rng, 2, 10);
  const sold = randomInt(rng, 2, 20);
  const had = baskets * each + sold;
  return {
    id,
    prompt: `Kaupmehel oli ${had} õuna. Ta müüs ${sold} õuna ja ülejäänud jagas võrdselt ${baskets} korvi peale. Mitu õuna on igas korvis?`,
    input,
    options: choices(rng, input, each, [each + 1, each - 1, had - sold]),
    answer: String(each),
    explanation: {
      what: 'Kaks sammu: kõigepealt leia, mitu õuna jäi alles, siis jaga need korvidesse.',
      how: `${had} − ${sold} = ${had - sold}. Siis ${had - sold} ${DIVIDE} ${baskets} = ${each}.`,
      why: 'Pikema ülesande jaoks tee esmalt üks samm ja kasuta selle vastust järgmises.'
    }
  };
}

/* ---------------------------------------------------- order of operations */

// "3 + 4 × 5 = ?" — multiplication and division before addition and subtraction.
export function orderOfOperations(rng: RNG, id: string, input: 'choice' | 'number'): KmQuestion {
  const a = randomInt(rng, 2, 9);
  const b = randomInt(rng, 2, 9);
  const add = randomInt(rng, 2, 20);
  const shape = randomInt(rng, 0, 3);
  if (shape === 0) {
    const answer = add + a * b;
    return {
      id,
      prompt: `${add} + ${times(a, b)} = ?`,
      input,
      options: choices(rng, input, answer, [(add + a) * b, answer + 1, a * b]),
      answer: String(answer),
      explanation: {
        what: 'Tehtes on liitmine ja korrutamine. Kumb enne?',
        how: `Kõigepealt korrutamine: ${times(a, b)} = ${a * b}. Siis liitmine: ${add} + ${a * b} = ${answer}.`,
        why: 'Korrutamine ja jagamine tehakse enne liitmist ja lahutamist.'
      }
    };
  }
  if (shape === 1) {
    const product = a * b;
    const start = product + add;
    const answer = start - product;
    return {
      id,
      prompt: `${start} − ${times(a, b)} = ?`,
      input,
      options: choices(rng, input, answer, [(start - a) * b, answer + a, product]),
      answer: String(answer),
      explanation: {
        what: 'Tehtes on lahutamine ja korrutamine. Kumb enne?',
        how: `Kõigepealt korrutamine: ${times(a, b)} = ${product}. Siis lahutamine: ${start} − ${product} = ${answer}.`,
        why: 'Korrutamine ja jagamine tehakse enne liitmist ja lahutamist.'
      }
    };
  }
  if (shape === 2) {
    const answer = (add + a) * b;
    return {
      id,
      prompt: `(${add} + ${a}) ${TIMES} ${b} = ?`,
      input,
      options: choices(rng, input, answer, [add + a * b, answer + b, answer - 1]),
      answer: String(answer),
      explanation: {
        what: 'Sulud ütlevad: see osa tee kõige enne.',
        how: `Sulgudes: ${add} + ${a} = ${add + a}. Siis ${times(add + a, b)} = ${answer}.`,
        why: 'Sulgudes olev tehe tehakse alati esimesena.'
      }
    };
  }
  const product = a * b;
  const answer = product / a + add;
  return {
    id,
    prompt: `${product} ${DIVIDE} ${a} + ${add} = ?`,
    input,
    options: choices(rng, input, answer, [Math.round(product / (a + add)) || answer + 2, answer + 1, b]),
    answer: String(answer),
    explanation: {
      what: 'Tehtes on jagamine ja liitmine. Kumb enne?',
      how: `Kõigepealt jagamine: ${product} ${DIVIDE} ${a} = ${b}. Siis liitmine: ${b} + ${add} = ${answer}.`,
      why: 'Korrutamine ja jagamine tehakse enne liitmist ja lahutamist.'
    }
  };
}
