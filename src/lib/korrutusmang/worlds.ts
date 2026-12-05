// The map: eight worlds in a fixed order (plan section "Learning path"). Only
// world 1 is built so far; the rest are drawn on the map as "coming".
// A level and a seed always produce the same round (seededRng), which is what
// lets the server grade a finished round without trusting the device.

import { seededRng, randomInt, type RNG } from '@/lib/random';
import type { KmLevel, KmQuestion, KmWorld } from '@/lib/korrutusmang/types';
import { additionToMultiplication, arrayCount, fairShare, groupsCount, groupsToAddition, pictureMultiplication, skipCount } from '@/lib/korrutusmang/world1';

export const KM_GENERATOR_VERSION = 'km-2026-12-a';

type QuestionMaker = (rng: RNG, id: string) => KmQuestion;

type LevelSpec = KmLevel & { makers: QuestionMaker[] };

function level(world: number, index: number, kind: KmLevel['kind'], title: string, goal: string, emoji: string, questionCount: number, makers: QuestionMaker[]): LevelSpec {
  return { id: `w${world}-l${index}`, world, index, kind, title, goal, emoji, questionCount, makers };
}

const WORLD1_LEVELS: LevelSpec[] = [
  level(1, 1, 'avasta', 'Kadunud korvid', 'Rebane leidis peidetud õunakorvid. Loe kokku, kui palju saaki on.', '🧺', 8, [
    (rng, id) => groupsCount(rng, id, 3, 3)
  ]),
  level(1, 2, 'harjuta', 'Korvide saladus', 'Iga korv peidab endas liitmist. Leia õige.', '🗝️', 8, [
    (rng, id) => groupsCount(rng, id, 4, 4),
    (rng, id) => groupsToAddition(rng, id, 4, 4)
  ]),
  level(1, 3, 'avasta', 'Jänese salarada', 'Jänes kihutab kahe kaupa. Ennusta, kuhu ta maandub.', '🐇', 8, [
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
  level(1, 6, 'avasta', 'Võlumärk', 'Muuda pikk liitmine üheks võlumärgiks ×.', '✨', 8, [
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

const COMING: Array<Omit<KmWorld, 'levels' | 'ready'>> = [
  { id: 2, name: 'Jänese aas', emoji: '🐇', description: 'Lihtsad tabelid: ×1, ×10, ×2, ×5 ja ×0.' },
  { id: 3, name: 'Siili sild', emoji: '🦔', description: 'Pööra tegurid ümber, ×4 ja ×3.' },
  { id: 4, name: 'Karu koopad', emoji: '🐻', description: 'Rasked tabelid: ×6, ×9, ×8 ja ×7.' },
  { id: 5, name: 'Öökulli torn', emoji: '🦉', description: 'Jagamine ja puuduv arv.' },
  { id: 6, name: 'Hiiglaste mäed', emoji: '⛰️', description: 'Suured arvud: ×10, ×100, ×1000.' },
  { id: 7, name: 'Muinasjutuküla', emoji: '🏰', description: 'Tekstülesanded.' },
  { id: 8, name: 'Draakoni loss', emoji: '🐉', description: 'Kõik koos: meistri ülesanded.' }
];

function publicLevel(spec: LevelSpec): KmLevel {
  const { id, world, index, kind, title, goal, emoji, questionCount } = spec;
  return { id, world, index, kind, title, goal, emoji, questionCount };
}

export const KM_WORLDS: KmWorld[] = [
  { id: 1, name: 'Õunamets', emoji: '🍎', description: 'Mis on korrutamine: korvid, hüpped, read ja võrdne jagamine.', ready: true, levels: WORLD1_LEVELS.map(publicLevel) },
  ...COMING.map((world) => ({ ...world, ready: false, levels: [] }))
];

const LEVEL_SPECS = new Map<string, LevelSpec>(WORLD1_LEVELS.map((spec) => [spec.id, spec]));

export function findLevel(levelId: string): KmLevel | null {
  const spec = LEVEL_SPECS.get(levelId);
  return spec ? publicLevel(spec) : null;
}

// The questions of one round. Makers take turns (shuffled per round), and an
// exact repeat of a prompt is redrawn a few times so a round rarely asks the
// same thing twice.
export function generateRound(levelId: string, seed: number): KmQuestion[] {
  const spec = LEVEL_SPECS.get(levelId);
  if (!spec) throw new Error(`Unknown Korrutusmäng level ${levelId}`);
  const rng = seededRng(seed);
  const offset = randomInt(rng, 0, spec.makers.length - 1);
  const questions: KmQuestion[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < spec.questionCount; index += 1) {
    const maker = spec.makers[(index + offset) % spec.makers.length];
    const id = `${levelId}-q${index}`;
    let question = maker(rng, id);
    for (let retry = 0; retry < 5 && seen.has(question.prompt + question.answer); retry += 1) question = maker(rng, id);
    seen.add(question.prompt + question.answer);
    questions.push(question);
  }
  return questions;
}
