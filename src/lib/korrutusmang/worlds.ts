// The map: ten worlds in a fixed order (plan section "Learning path"), all
// built. Worlds 6–8 use the makers in bignumbers.ts, worlds 9–10 (added
// 16.12 for Kiur) those in masters.ts.
// A level and a seed always produce the same round (seededRng), which is what
// lets the server grade a finished round without trusting the device.

import { seededRng, randomInt, type RNG } from '@/lib/random';
import type { KmFact, KmLevel, KmQuestion, KmWorld } from '@/lib/korrutusmang/types';
import { divide, factFamily, missingDividend, missingFactor, multiply, pickPair, reviewFact, storyMultiply, trueOrFalse, turnAround } from '@/lib/korrutusmang/facts';
import { additionToMultiplication, arrayCount, fairShare, groupsCount, groupsToAddition, pictureMultiplication, skipCount } from '@/lib/korrutusmang/world1';
import { dividePower, missingPower, orderOfOperations, roundTimes, splitDivide, splitTimes, storyGroups, storyShare, storyTimes, storyTimesMore, storyTwoSteps, timesPower } from '@/lib/korrutusmang/bignumbers';
import { columnTimes, compareExpressions, longDivide, priceStory, remainderDivide, remainderStory, speedStory, tensByTens, threeSteps, timesOrMore, workBackwards } from '@/lib/korrutusmang/masters';

// km-2026-12-d: Peeglisaal draws squares from 2 to 10 (nine, for eight
// questions) and every level redraws a repeated question up to 30 times, so a
// round practically never asks the same thing twice. Rounds made with
// km-2026-12-c (a phone that started one before the update, or one still
// waiting offline) are graded with that version's questions.
export const KM_GENERATOR_VERSION_C = 'km-2026-12-c';
export const KM_GENERATOR_VERSION = 'km-2026-12-d';
export const KM_GENERATOR_VERSIONS = [KM_GENERATOR_VERSION_C, KM_GENERATOR_VERSION] as const;
export type KmGeneratorVersion = (typeof KM_GENERATOR_VERSIONS)[number];
export function isKmGeneratorVersion(value: unknown): value is KmGeneratorVersion {
  return typeof value === 'string' && (KM_GENERATOR_VERSIONS as readonly string[]).includes(value);
}

type QuestionMaker = (rng: RNG, id: string, version?: string) => KmQuestion;

type LevelSpec = KmLevel & { makers: QuestionMaker[] };

function level(world: number, index: number, kind: KmLevel['kind'], title: string, goal: string, emoji: string, questionCount: number, makers: QuestionMaker[]): LevelSpec {
  return { id: `w${world}-l${index}`, world, index, kind, title, goal, emoji, questionCount, makers };
}

const WORLD1_LEVELS: LevelSpec[] = [
  level(1, 1, 'avasta', 'Kadunud korvid', 'Metsast leiti peidetud õunakorvid. Loe kokku, kui palju saaki on.', '🧺', 8, [
    (rng, id) => groupsCount(rng, id, 3, 3)
  ]),
  level(1, 2, 'harjuta', 'Korvide saladus', 'Igas korvide reas on peidus liitmistehe. Leia õige tehe.', '🗝️', 8, [
    (rng, id) => groupsCount(rng, id, 4, 4),
    (rng, id) => groupsToAddition(rng, id, 4, 4)
  ]),
  level(1, 3, 'avasta', 'Jänese salarada', 'Jänes hüppab kahe kaupa. Arva ära, kuhu ta maandub.', '🐇', 8, [
    (rng, id) => skipCount(rng, id, 2, 5)
  ]),
  level(1, 4, 'harjuta', 'Üle metsajõe', 'Hüppa kividel viie ja kümne kaupa üle jõe.', '🪨', 8, [
    (rng, id) => skipCount(rng, id, 5, 5),
    (rng, id) => skipCount(rng, id, 10, 5),
    (rng, id) => skipCount(rng, id, 2, 6)
  ]),
  level(1, 5, 'avasta', 'Kuninga viljapuuaed', 'Puud kasvavad ridades. Loe kogu aed kokku.', '🌳', 8, [
    (rng, id) => arrayCount(rng, id, 4, 4)
  ]),
  level(1, 6, 'avasta', 'Võlumärk', 'Kirjuta pikk liitmistehe lühidalt võlumärgiga ×.', '✨', 8, [
    (rng, id) => additionToMultiplication(rng, id, 4, 5),
    (rng, id) => pictureMultiplication(rng, id, 3, 4)
  ]),
  level(1, 7, 'avasta', 'Saagi jagamine', 'Jaga saak ausalt, et keegi ei jääks ilma.', '⚖️', 8, [
    (rng, id) => fairShare(rng, id, 3, 4)
  ]),
  level(1, 8, 'boss', 'Õunametsa valvur', 'Valvur laseb edasi ainult need, kes oskavad kõike.', '🐺', 10, [
    (rng, id) => groupsCount(rng, id, 4, 5),
    (rng, id) => skipCount(rng, id, 5, 5),
    (rng, id) => arrayCount(rng, id, 4, 5, 'number'),
    (rng, id) => pictureMultiplication(rng, id, 4, 5),
    (rng, id) => fairShare(rng, id, 4, 5)
  ])
];

const W2_TABLES = [2, 5, 10] as const;
const WORLD2_LEVELS: LevelSpec[] = [
  level(2, 1, 'avasta', 'Kümne sõdurid', 'Kui korrutad kümnega, saab arv lõppu nulli.', '🛡️', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [10]), 'choice')
  ]),
  level(2, 2, 'avasta', 'Kahekordne jõud', 'Kahega korrutamine on kahekordistamine.', '⚔️', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [2]), 'choice'),
    (rng, id) => storyMultiply(rng, id, pickPair(rng, [2], [2, 3, 4, 5]), 'choice')
  ]),
  level(2, 3, 'avasta', 'Viie sõrme loits', 'Viis on pool kümnest.', '🖐️', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [5]), 'choice')
  ]),
  level(2, 4, 'avasta', 'Ühe ja nulli mõistatus', 'Mis juhtub, kui korrutad ühe või nulliga?', '🔮', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [1]), 'choice'),
    (rng, id) => multiply(rng, id, pickPair(rng, [0]), 'choice')
  ]),
  level(2, 5, 'harjuta', 'Aasa tormijooks', 'Kaks, viis ja kümme läbisegi. Kirjuta vastus ise.', '💨', 10, [
    (rng, id) => multiply(rng, id, pickPair(rng, W2_TABLES), 'number')
  ]),
  level(2, 6, 'avasta', 'Jänese talvevarud', 'Jaga varud võrdselt. Jagamine on korrutamise vastand.', '🥕', 8, [
    (rng, id) => divide(rng, id, pickPair(rng, W2_TABLES), 'choice'),
    (rng, id) => trueOrFalse(rng, id, pickPair(rng, W2_TABLES), 'div')
  ]),
  level(2, 7, 'harjuta', 'Valvurite proov', 'Korrutamine ja jagamine segamini.', '🏹', 10, [
    (rng, id) => multiply(rng, id, pickPair(rng, W2_TABLES), 'number'),
    (rng, id) => divide(rng, id, pickPair(rng, W2_TABLES), 'number'),
    (rng, id) => trueOrFalse(rng, id, pickPair(rng, W2_TABLES), 'mul')
  ]),
  level(2, 8, 'boss', 'Jäneste kuningas', 'Aasa valitseja tahab näha, et oskad kõike.', '👑', 12, [
    (rng, id) => multiply(rng, id, pickPair(rng, [0, 1, 2, 5, 10]), 'number'),
    (rng, id) => divide(rng, id, pickPair(rng, W2_TABLES), 'number'),
    (rng, id) => storyMultiply(rng, id, pickPair(rng, W2_TABLES, [2, 3, 4, 5, 6]), 'number')
  ])
];

const W3_TABLES = [3, 4] as const;
const W3_ALL = [2, 3, 4, 5, 10] as const;
const WORLD3_LEVELS: LevelSpec[] = [
  level(3, 1, 'avasta', 'Pööratud sild', 'Kui tegurid ära vahetada, jääb vastus samaks.', '🔄', 8, [
    (rng, id) => turnAround(rng, id, pickPair(rng, [2, 5, 10], [3, 4, 6, 7, 8, 9]))
  ]),
  level(3, 2, 'avasta', 'Nelja torni', 'Neljaga korrutamiseks kahekordista kaks korda.', '🏰', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [4]), 'choice')
  ]),
  level(3, 3, 'avasta', 'Kolmikute rada', 'Kolmega korrutades: kaks korda ja veel üks kord.', '🔱', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [3]), 'choice')
  ]),
  level(3, 4, 'harjuta', 'Silla kivid', 'Kolm ja neli läbisegi. Kirjuta vastus ise.', '🪨', 10, [
    (rng, id) => multiply(rng, id, pickPair(rng, W3_TABLES), 'number'),
    (rng, id) => storyMultiply(rng, id, pickPair(rng, W3_TABLES, [2, 3, 4, 5, 6]), 'number')
  ]),
  level(3, 5, 'avasta', 'Siili sahver', 'Jaga kolme ja neljaga.', '🍎', 8, [
    (rng, id) => divide(rng, id, pickPair(rng, W3_TABLES), 'choice')
  ]),
  level(3, 6, 'avasta', 'Kadunud kivi', 'Leia puuduv arv.', '🧩', 8, [
    (rng, id) => missingFactor(rng, id, pickPair(rng, W3_ALL), 'choice')
  ]),
  level(3, 7, 'harjuta', 'Ülekäigu proov', 'Kõik seni õpitud tabelid koos.', '🌉', 10, [
    (rng, id) => multiply(rng, id, pickPair(rng, W3_ALL), 'number'),
    (rng, id) => divide(rng, id, pickPair(rng, W3_ALL), 'number'),
    (rng, id) => turnAround(rng, id, pickPair(rng, W3_ALL, [6, 7, 8, 9]))
  ]),
  level(3, 8, 'boss', 'Sillatroll', 'Troll laseb üle silla ainult nutikad rändurid.', '🧌', 12, [
    (rng, id) => multiply(rng, id, pickPair(rng, W3_TABLES), 'number'),
    (rng, id) => divide(rng, id, pickPair(rng, W3_TABLES), 'number'),
    (rng, id) => missingFactor(rng, id, pickPair(rng, W3_ALL), 'number')
  ])
];

const W4_TABLES = [6, 7, 8, 9] as const;
const WORLD4_LEVELS: LevelSpec[] = [
  level(4, 1, 'avasta', 'Kuue koobas', 'Kuuega korrutades: viis korda ja veel üks kord.', '🕯️', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [6]), 'choice')
  ]),
  level(4, 2, 'avasta', 'Üheksa nõidus', 'Üheksaga korrutades: kümme korda ja üks kord maha.', '🧙', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [9]), 'choice')
  ]),
  level(4, 3, 'avasta', 'Kaheksa jalga', 'Kaheksaga korrutades: kahekordista kolm korda järjest.', '🕷️', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [8]), 'choice')
  ]),
  level(4, 4, 'avasta', 'Seitsme saladus', 'Seitsmega korrutades: viis korda ja veel kaks korda.', '🗝️', 8, [
    (rng, id) => multiply(rng, id, pickPair(rng, [7]), 'choice')
  ]),
  level(4, 5, 'avasta', 'Peeglisaal', 'Arv korrutatud iseendaga: 6 × 6, 7 × 7, 8 × 8.', '🪞', 8, [
    (rng, id, version) => {
      const squares = version === KM_GENERATOR_VERSION_C ? [3, 4, 5, 6, 7, 8, 9] : [2, 3, 4, 5, 6, 7, 8, 9, 10];
      const n = squares[Math.floor(rng() * squares.length)];
      return multiply(rng, id, { table: n, other: n }, 'choice');
    }
  ]),
  level(4, 6, 'harjuta', 'Sügav kaevandus', 'Rasked tabelid läbisegi. Kirjuta vastus ise.', '⛏️', 10, [
    (rng, id) => multiply(rng, id, pickPair(rng, W4_TABLES), 'number')
  ]),
  level(4, 7, 'harjuta', 'Karu meevaras', 'Jaga kuue, seitsme, kaheksa ja üheksaga.', '🍯', 10, [
    (rng, id) => divide(rng, id, pickPair(rng, W4_TABLES), 'number'),
    (rng, id) => trueOrFalse(rng, id, pickPair(rng, W4_TABLES), 'mul')
  ]),
  level(4, 8, 'boss', 'Karude kuningas', 'Koobaste valitseja on kõige tugevam vastane.', '🐻', 12, [
    (rng, id) => multiply(rng, id, pickPair(rng, W4_TABLES), 'number'),
    (rng, id) => divide(rng, id, pickPair(rng, W4_TABLES), 'number'),
    (rng, id) => storyMultiply(rng, id, pickPair(rng, W4_TABLES, [3, 4, 5, 6, 7]), 'number')
  ])
];

const ALL_TABLES = [2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const WORLD5_LEVELS: LevelSpec[] = [
  level(5, 1, 'avasta', 'Torni värav', 'Iga korrutamine peidab kaks jagamist.', '🚪', 8, [
    (rng, id) => factFamily(rng, id, pickPair(rng, ALL_TABLES, [2, 3, 4, 5, 6, 7, 8, 9]))
  ]),
  level(5, 2, 'avasta', 'Öökulli raamatukogu', 'Jagades mõtle korrutamisele.', '📜', 8, [
    (rng, id) => divide(rng, id, pickPair(rng, ALL_TABLES), 'choice')
  ]),
  level(5, 3, 'avasta', 'Kadunud tegur', 'Leia arv, mis on peidus.', '🔍', 8, [
    (rng, id) => missingFactor(rng, id, pickPair(rng, ALL_TABLES), 'choice')
  ]),
  level(5, 4, 'harjuta', 'Tõe kivi', 'Kas tehe on õige või vale?', '💎', 10, [
    (rng, id) => trueOrFalse(rng, id, pickPair(rng, ALL_TABLES), 'mul'),
    (rng, id) => trueOrFalse(rng, id, pickPair(rng, ALL_TABLES), 'div')
  ]),
  level(5, 5, 'avasta', 'Varjatud jagatav', 'Mis arvu jagati?', '🌑', 8, [
    (rng, id) => missingDividend(rng, id, pickPair(rng, ALL_TABLES), 'choice')
  ]),
  level(5, 6, 'harjuta', 'Öine tormijooks', 'Jagamine kõigi tabelitega. Kirjuta vastus ise.', '🌙', 10, [
    (rng, id) => divide(rng, id, pickPair(rng, ALL_TABLES), 'number')
  ]),
  level(5, 7, 'harjuta', 'Torni trepp', 'Leia puuduv arv, ükskõik kus see peidus on.', '🪜', 10, [
    (rng, id) => missingFactor(rng, id, pickPair(rng, ALL_TABLES), 'number'),
    (rng, id) => missingDividend(rng, id, pickPair(rng, ALL_TABLES), 'number')
  ]),
  level(5, 8, 'boss', 'Öökulli mõistatus', 'Tarkuse torni valvur küsib raskeid küsimusi.', '🦉', 12, [
    (rng, id) => multiply(rng, id, pickPair(rng, ALL_TABLES), 'number'),
    (rng, id) => divide(rng, id, pickPair(rng, ALL_TABLES), 'number'),
    (rng, id) => missingFactor(rng, id, pickPair(rng, ALL_TABLES), 'number'),
    (rng, id) => missingDividend(rng, id, pickPair(rng, ALL_TABLES), 'number')
  ])
];

const POWERS = [10, 100, 1000] as const;
const bigPower = (rng: RNG) => POWERS[randomInt(rng, 0, POWERS.length - 1)];
const WORLD6_LEVELS: LevelSpec[] = [
  level(6, 1, 'avasta', 'Hiiglase sammud', 'Kümnega korrutades saab arv lõppu ühe nulli.', '👣', 10, [
    (rng, id) => timesPower(rng, id, 10, 'choice')
  ]),
  level(6, 2, 'avasta', 'Pilvedest kõrgemal', 'Sajaga korrutades tuleb lõppu kaks nulli, tuhandega kolm.', '☁️', 10, [
    (rng, id) => timesPower(rng, id, 100, 'choice'),
    (rng, id) => timesPower(rng, id, 1000, 'choice')
  ]),
  level(6, 3, 'avasta', 'Lumelaviin', 'Jagades kümne, saja või tuhandega kaovad nullid lõpust.', '❄️', 10, [
    (rng, id) => dividePower(rng, id, bigPower(rng), 'choice')
  ]),
  level(6, 4, 'harjuta', 'Kaljuronija rada', 'Korruta ja jaga suurte arvudega. Kirjuta vastus ise.', '🧗', 10, [
    (rng, id) => timesPower(rng, id, bigPower(rng), 'number'),
    (rng, id) => dividePower(rng, id, bigPower(rng), 'number')
  ]),
  level(6, 5, 'avasta', 'Kuldsed rahnud', 'Korruta ilma nullideta ja pane nullid lõppu tagasi.', '💰', 10, [
    (rng, id) => roundTimes(rng, id, 'choice')
  ]),
  level(6, 6, 'harjuta', 'Kadunud mäerada', 'Leia arv, mis on hiiglase tehtes peidus.', '🧭', 10, [
    (rng, id) => missingPower(rng, id, bigPower(rng), 'number'),
    (rng, id) => roundTimes(rng, id, 'number')
  ]),
  level(6, 7, 'avasta', 'Kotkapesa', 'Jaota suur arv kümneteks ja üheliteks ning korruta osad eraldi.', '🦅', 10, [
    (rng, id) => splitTimes(rng, id, 'choice')
  ]),
  level(6, 8, 'boss', 'Mäehiiglane', 'Hiiglane laseb mäest üle ainult need, kes suuri arve ei karda.', '🗿', 12, [
    (rng, id) => timesPower(rng, id, bigPower(rng), 'number'),
    (rng, id) => dividePower(rng, id, bigPower(rng), 'number'),
    (rng, id) => roundTimes(rng, id, 'number'),
    (rng, id) => missingPower(rng, id, bigPower(rng), 'number'),
    (rng, id) => splitTimes(rng, id, 'number')
  ])
];

const WORLD7_LEVELS: LevelSpec[] = [
  level(7, 1, 'avasta', 'Pagari saiad', 'Kui igas osas on sama palju, leiad kogu hulga korrutamisega.', '🥐', 10, [
    (rng, id) => storyTimes(rng, id, 'choice')
  ]),
  level(7, 2, 'avasta', 'Päkapikkude aare', 'Jaga aare võrdselt, et kõik saaksid sama palju.', '💎', 10, [
    (rng, id) => storyShare(rng, id, 'choice')
  ]),
  level(7, 3, 'avasta', 'Rüütlite rivi', 'Kui tead, kui suur on üks rühm, leiad jagades rühmade arvu.', '🛡️', 10, [
    (rng, id) => storyGroups(rng, id, 'choice')
  ]),
  level(7, 4, 'harjuta', 'Laadapäev', 'Korrutada või jagada? Otsusta ise ja kirjuta vastus.', '🎪', 10, [
    (rng, id) => storyTimes(rng, id, 'number'),
    (rng, id) => storyShare(rng, id, 'number'),
    (rng, id) => storyGroups(rng, id, 'number')
  ]),
  level(7, 5, 'avasta', 'Veskimehe jahukotid', 'Suure arvu jagamiseks võta see kaheks kergeks osaks.', '🌾', 10, [
    (rng, id) => splitDivide(rng, id, 'choice')
  ]),
  level(7, 6, 'avasta', 'Karu ja siili võistlus', '„Korda rohkem” on korrutamine, „korda vähem” jagamine.', '⚖️', 10, [
    (rng, id) => storyTimesMore(rng, id, 'choice')
  ]),
  level(7, 7, 'harjuta', 'Nõia turukäik', 'Tee esimene samm ja kasuta selle vastust teises.', '🧪', 10, [
    (rng, id) => storyTwoSteps(rng, id, 'number'),
    (rng, id) => storyTimesMore(rng, id, 'number'),
    (rng, id) => splitDivide(rng, id, 'number')
  ]),
  level(7, 8, 'boss', 'Metsanõid', 'Nõia mõistatused on pikad ja kavalad. Loe hoolega!', '🧙‍♀️', 12, [
    (rng, id) => storyTimes(rng, id, 'number'),
    (rng, id) => storyShare(rng, id, 'number'),
    (rng, id) => storyGroups(rng, id, 'number'),
    (rng, id) => storyTimesMore(rng, id, 'number'),
    (rng, id) => storyTwoSteps(rng, id, 'number')
  ])
];

const WORLD8_LEVELS: LevelSpec[] = [
  level(8, 1, 'avasta', 'Lossi värav', 'Korruta ja jaga enne, kui liidad või lahutad.', '🏰', 10, [
    (rng, id) => orderOfOperations(rng, id, 'choice')
  ]),
  level(8, 2, 'harjuta', 'Sulgude needus', 'Mis on sulgudes, see tee kõige enne.', '🔒', 10, [
    (rng, id) => orderOfOperations(rng, id, 'number')
  ]),
  level(8, 3, 'harjuta', 'Varakamber', 'Suured arvud läbisegi. Kirjuta vastus ise.', '🪙', 10, [
    (rng, id) => timesPower(rng, id, bigPower(rng), 'number'),
    (rng, id) => dividePower(rng, id, bigPower(rng), 'number'),
    (rng, id) => roundTimes(rng, id, 'number')
  ]),
  level(8, 4, 'harjuta', 'Salakäigud', 'Leia peidetud arv, ükskõik kus see on.', '🗺️', 10, [
    (rng, id) => missingPower(rng, id, bigPower(rng), 'number'),
    (rng, id) => missingFactor(rng, id, pickPair(rng, ALL_TABLES), 'number'),
    (rng, id) => missingDividend(rng, id, pickPair(rng, ALL_TABLES), 'number')
  ]),
  level(8, 5, 'harjuta', 'Kellatorn', 'Võta suured arvud osadeks ja arvuta peast.', '🔔', 10, [
    (rng, id) => splitTimes(rng, id, 'number', 99),
    (rng, id) => splitDivide(rng, id, 'number')
  ]),
  level(8, 6, 'harjuta', 'Rüütlisaal', 'Suured tekstülesanded. Loe iga lause hoolega läbi.', '⚔️', 10, [
    (rng, id) => storyTimes(rng, id, 'number', true),
    (rng, id) => storyTwoSteps(rng, id, 'number'),
    (rng, id) => storyTimesMore(rng, id, 'number')
  ]),
  level(8, 7, 'harjuta', 'Draakoni pesa', 'Kõik, mida oskad, läbisegi.', '🥚', 10, [
    (rng, id) => orderOfOperations(rng, id, 'number'),
    (rng, id) => timesPower(rng, id, bigPower(rng), 'number'),
    (rng, id) => splitTimes(rng, id, 'number', 99),
    (rng, id) => storyTimes(rng, id, 'number', true),
    (rng, id) => divide(rng, id, pickPair(rng, ALL_TABLES), 'number')
  ]),
  level(8, 8, 'boss', 'Draakon', 'Viimane ja kõige tugevam vastane. Näita, mida kõike oskad!', '🐉', 15, [
    (rng, id) => orderOfOperations(rng, id, 'number'),
    (rng, id) => timesPower(rng, id, bigPower(rng), 'number'),
    (rng, id) => dividePower(rng, id, bigPower(rng), 'number'),
    (rng, id) => missingPower(rng, id, bigPower(rng), 'number'),
    (rng, id) => splitTimes(rng, id, 'number', 99),
    (rng, id) => splitDivide(rng, id, 'number'),
    (rng, id) => storyTimes(rng, id, 'number', true),
    (rng, id) => storyTwoSteps(rng, id, 'number'),
    (rng, id) => storyTimesMore(rng, id, 'number')
  ])
];

// World 9: written multiplication and division with bigger numbers, and
// division with a remainder (Kaur 16.12: harder stages for Kiur).
const WORLD9_LEVELS: LevelSpec[] = [
  level(9, 1, 'avasta', 'Karbirand', 'Suurt arvu on kergem korrutada osade kaupa.', '🐚', 10, [
    (rng, id) => columnTimes(rng, id, 'choice', 2)
  ]),
  level(9, 2, 'avasta', 'Laevalaadung', 'Sajad, kümned ja ühelised: korruta igaüht eraldi.', '🚢', 10, [
    (rng, id) => columnTimes(rng, id, 'choice', 3)
  ]),
  level(9, 3, 'harjuta', 'Kalurite võrgud', 'Kümned korda kümned. Ära kaota ühtegi nulli!', '🎣', 10, [
    (rng, id) => tensByTens(rng, id, 'number'),
    (rng, id) => columnTimes(rng, id, 'number', 2)
  ]),
  level(9, 4, 'avasta', 'Merihobu aare', 'Jaga suur arv osadeks, mida on kerge jagada.', '🪸', 10, [
    (rng, id) => longDivide(rng, id, 'choice')
  ]),
  level(9, 5, 'harjuta', 'Tormine meri', 'Korruta ja jaga suuri arve. Kirjuta vastus ise.', '🌊', 10, [
    (rng, id) => longDivide(rng, id, 'number'),
    (rng, id) => columnTimes(rng, id, 'number', 3)
  ]),
  level(9, 6, 'avasta', 'Üleliigsed pärlid', 'Kõik ei jagu alati võrdselt. Mis üle jääb, on jääk.', '🦪', 10, [
    (rng, id) => remainderDivide(rng, id, 'choice'),
    (rng, id) => remainderDivide(rng, id, 'number')
  ]),
  level(9, 7, 'harjuta', 'Paadisõit', 'Loe hoolega, mida küsitakse: täis karpe, sõite või jääki.', '⛵', 10, [
    (rng, id) => remainderStory(rng, id, 'number'),
    (rng, id) => remainderDivide(rng, id, 'number')
  ]),
  level(9, 8, 'boss', 'Merekuningas', 'Merekuningas laseb oma saarelt lahkuda ainult tõelistel meistritel.', '🔱', 15, [
    (rng, id) => columnTimes(rng, id, 'number', 3),
    (rng, id) => longDivide(rng, id, 'number'),
    (rng, id) => tensByTens(rng, id, 'number'),
    (rng, id) => remainderDivide(rng, id, 'number'),
    (rng, id) => remainderStory(rng, id, 'number'),
    (rng, id) => columnTimes(rng, id, 'number', 2)
  ])
];

// World 10: word problems of every kind, comparing and "work backwards"
// equations. The texts are short and plain (Kaur 16.12: Kiur finds word
// problems hard, so they must be in easy, natural Estonian).
const WORLD10_LEVELS: LevelSpec[] = [
  level(10, 1, 'avasta', 'Tähelaat', 'Hind, hulk ja raha: kui tead kahte, leiad kolmanda.', '🛍️', 10, [
    (rng, id) => priceStory(rng, id, 'choice')
  ]),
  level(10, 2, 'avasta', 'Kuldsed kaalud', 'Kumb on suurem? Ja kas „mitu korda” või „mitu rohkem”?', '⚖️', 10, [
    (rng, id) => compareExpressions(rng, id),
    (rng, id) => timesOrMore(rng, id, 'choice')
  ]),
  level(10, 3, 'harjuta', 'Lendav vaip', 'Kiirus, aeg ja teepikkus. Kirjuta vastus ise.', '🧞', 10, [
    (rng, id) => speedStory(rng, id, 'number'),
    (rng, id) => priceStory(rng, id, 'number')
  ]),
  level(10, 4, 'harjuta', 'Võlurite mõistatus', 'Leia peidetud arv, kui mõtled tagurpidi.', '🔮', 10, [
    (rng, id) => workBackwards(rng, id)
  ]),
  level(10, 5, 'harjuta', 'Kolm võtit', 'Pikad ülesanded: tee üks samm korraga.', '🗝️', 10, [
    (rng, id) => threeSteps(rng, id, 'number'),
    (rng, id) => storyTwoSteps(rng, id, 'number')
  ]),
  level(10, 6, 'harjuta', 'Komeedi saba', 'Suured arvud läbisegi. Kirjuta vastus ise.', '☄️', 10, [
    (rng, id) => columnTimes(rng, id, 'number', 3),
    (rng, id) => longDivide(rng, id, 'number'),
    (rng, id) => tensByTens(rng, id, 'number'),
    (rng, id) => remainderDivide(rng, id, 'number')
  ]),
  level(10, 7, 'harjuta', 'Tähesaju öö', 'Igasugused tekstülesanded läbisegi. Loe iga lause läbi.', '🌠', 10, [
    (rng, id) => priceStory(rng, id, 'number', true),
    (rng, id) => timesOrMore(rng, id, 'number'),
    (rng, id) => speedStory(rng, id, 'number'),
    (rng, id) => remainderStory(rng, id, 'number'),
    (rng, id) => threeSteps(rng, id, 'number')
  ]),
  level(10, 8, 'boss', 'Tähtede valvur', 'Kõige kõrgem torn ja kõige targem valvur. Näita, mida oskad!', '🌟', 15, [
    (rng, id) => threeSteps(rng, id, 'number'),
    (rng, id) => columnTimes(rng, id, 'number', 3),
    (rng, id) => priceStory(rng, id, 'number', true),
    (rng, id) => longDivide(rng, id, 'number'),
    (rng, id) => timesOrMore(rng, id, 'number'),
    (rng, id) => workBackwards(rng, id),
    (rng, id) => remainderStory(rng, id, 'number'),
    (rng, id) => speedStory(rng, id, 'number')
  ])
];

function publicLevel(spec: LevelSpec): KmLevel {
  const { id, world, index, kind, title, goal, emoji, questionCount } = spec;
  return { id, world, index, kind, title, goal, emoji, questionCount };
}

export const KM_WORLDS: KmWorld[] = [
  { id: 1, name: 'Õunamets', emoji: '🍎', description: 'Mis on korrutamine.', ready: true, levels: WORLD1_LEVELS.map(publicLevel) },
  { id: 2, name: 'Jänese aas', emoji: '🐇', description: 'Lihtsad tabelid: ×1, ×10, ×2, ×5 ja ×0.', ready: true, levels: WORLD2_LEVELS.map(publicLevel) },
  { id: 3, name: 'Siili sild', emoji: '🦔', description: 'Pööra tegurid ümber, ×4 ja ×3.', ready: true, levels: WORLD3_LEVELS.map(publicLevel) },
  { id: 4, name: 'Karu koopad', emoji: '🐻', description: 'Rasked tabelid: ×6, ×9, ×8 ja ×7.', ready: true, levels: WORLD4_LEVELS.map(publicLevel) },
  { id: 5, name: 'Öökulli torn', emoji: '🦉', description: 'Jagamine ja puuduv arv.', ready: true, levels: WORLD5_LEVELS.map(publicLevel) },
  { id: 6, name: 'Hiiglaste mäed', emoji: '⛰️', description: 'Suured arvud: ×10, ×100, ×1000 ja tagasi.', ready: true, levels: WORLD6_LEVELS.map(publicLevel) },
  { id: 7, name: 'Muinasjutuküla', emoji: '🏘️', description: 'Tekstülesanded: korruta, jaga ja mõtle kahe sammuga.', ready: true, levels: WORLD7_LEVELS.map(publicLevel) },
  { id: 8, name: 'Draakoni loss', emoji: '🐉', description: 'Kõik koos: tehete järjekord ja meistri ülesanded.', ready: true, levels: WORLD8_LEVELS.map(publicLevel) },
  { id: 9, name: 'Merekuninga saar', emoji: '🔱', description: 'Suurte arvude korrutamine ja jagamine, jäägiga jagamine.', ready: true, levels: WORLD9_LEVELS.map(publicLevel) },
  { id: 10, name: 'Tähtede kuningriik', emoji: '🌟', description: 'Tekstülesanded, võrdlemine ja tagurpidi mõtlemine.', ready: true, levels: WORLD10_LEVELS.map(publicLevel) }
];

const LEVEL_SPECS = new Map<string, LevelSpec>([...WORLD1_LEVELS, ...WORLD2_LEVELS, ...WORLD3_LEVELS, ...WORLD4_LEVELS, ...WORLD5_LEVELS, ...WORLD6_LEVELS, ...WORLD7_LEVELS, ...WORLD8_LEVELS, ...WORLD9_LEVELS, ...WORLD10_LEVELS].map((spec) => [spec.id, spec]));

export function findLevel(levelId: string): KmLevel | null {
  const spec = LEVEL_SPECS.get(levelId);
  return spec ? publicLevel(spec) : null;
}

// How many review questions a round of this level may carry: about a third of
// a practice level from world 2 on. World 1 and bosses have none.
export function reviewSlots(level: KmLevel): number {
  if (level.world < 2 || level.kind === 'boss') return 0;
  return Math.floor(level.questionCount / 3);
}

// The questions of one round. Makers take turns (shuffled per round), and an
// exact repeat of a prompt is redrawn a few times so a round rarely asks the
// same thing twice. `review` (the child's weak facts, at most reviewSlots)
// replaces the last questions of the round.
export function generateRound(levelId: string, seed: number, review: KmFact[] = [], version: KmGeneratorVersion = KM_GENERATOR_VERSION): KmQuestion[] {
  const spec = LEVEL_SPECS.get(levelId);
  if (!spec) throw new Error(`Unknown Korrutusmäng level ${levelId}`);
  const rng = seededRng(seed);
  const offset = randomInt(rng, 0, spec.makers.length - 1);
  const reviews = review.slice(0, reviewSlots(spec));
  const questions: KmQuestion[] = [];
  const seen = new Set<string>();
  const fresh = spec.questionCount - reviews.length;
  for (let index = 0; index < fresh; index += 1) {
    const maker = spec.makers[(index + offset) % spec.makers.length];
    const id = `${levelId}-q${index}`;
    const retries = version === KM_GENERATOR_VERSION_C ? 5 : 30;
    let question = maker(rng, id, version);
    for (let retry = 0; retry < retries && seen.has(question.prompt + question.answer); retry += 1) question = maker(rng, id, version);
    seen.add(question.prompt + question.answer);
    questions.push(question);
  }
  reviews.forEach((fact, index) => questions.push({ ...reviewFact(rng, `${levelId}-r${index}`, fact), review: true }));
  return questions;
}

/* ---------------------------------------------------------------- duels */

// A duel round: ten questions, each child at their own level. The tables come
// from the highest world the child has opened, so a first-grader in world 1
// counts baskets while a fourth-grader in world 4 does ×7.
export const KM_DUEL_QUESTIONS = 10;
export const KM_DUEL_GENERATOR_VERSION = 'km-duel-2026-12-a';

const DUEL_TABLES: Record<number, number[]> = {
  2: [1, 2, 5, 10],
  3: [2, 3, 4, 5, 10],
  4: [2, 3, 4, 5, 6, 7, 8, 9],
  5: [3, 4, 6, 7, 8, 9]
};

export function duelWorldFor(highestOpenWorld: number): number {
  return Math.max(1, Math.min(5, highestOpenWorld));
}

export function generateDuel(seed: number, world: number): KmQuestion[] {
  const rng = seededRng(seed);
  const tables = DUEL_TABLES[duelWorldFor(world)];
  const makers: QuestionMaker[] = tables
    ? world >= 3
      ? [(r, id) => multiply(r, id, pickPair(r, tables), 'number'), (r, id) => divide(r, id, pickPair(r, tables), 'number')]
      : [(r, id) => multiply(r, id, pickPair(r, tables), 'number')]
    : [(r, id) => groupsCount(r, id, 3, 4), (r, id) => skipCount(r, id, 2, 5), (r, id) => arrayCount(r, id, 3, 4)];
  const questions: KmQuestion[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < KM_DUEL_QUESTIONS; index += 1) {
    const maker = makers[index % makers.length];
    const id = `duel-q${index}`;
    let question = maker(rng, id);
    for (let retry = 0; retry < 5 && seen.has(question.prompt + question.answer); retry += 1) question = maker(rng, id);
    seen.add(question.prompt + question.answer);
    questions.push(question);
  }
  return questions;
}
