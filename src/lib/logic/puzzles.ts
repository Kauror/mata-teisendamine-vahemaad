import { pickRandom, randomInt, seededRng, shuffleWithRng, type RNG } from '@/lib/random';
import type { Learner } from '@/lib/shared/types';

// Nuputamine: logic puzzles for both children, each at their own level.
//
// A session is generated from (learner, seed) alone, on the phone and again on
// the server (scoreVerifier.verifyLogic), which is how a finished run is
// scored. So the output for a given seed is a contract: phones may hold
// unsynced runs made with it. Never change what this version generates. New or
// corrected puzzles go into a new generator version that keeps this one
// replayable (see LOGIC_GENERATOR_VERSION and capabilities.json).
//
// - logic-2026-12: the first version.
// - logic-2026-12b (QA 2026-12-15): no wrong hedgehog route that walks over the
//   apple, and one wrong route that is not a one-arrow change; the right number
//   or letter at an even place among the options; Muster rows that use every
//   option; real steps up in difficulty (Arvurida, Kirsi's sudoku, Mis ei
//   sobi); pictures in the trail clues; spelled-out hedgehog steps for Kirsi;
//   no hedgehog puzzle among a round's repeats.
//
// Every branch of an older version stays reachable by its version string and
// byte-identical (the fingerprint tests guard this), because a phone may still
// hold an unsynced run made with it.
export const LOGIC_GENERATOR_VERSION_V1 = 'logic-2026-12';
export const LOGIC_GENERATOR_VERSION_V2 = 'logic-2026-12b';
export const LOGIC_GENERATOR_VERSIONS = [LOGIC_GENERATOR_VERSION_V1, LOGIC_GENERATOR_VERSION_V2] as const;
export type LogicGeneratorVersion = (typeof LOGIC_GENERATOR_VERSIONS)[number];
export const LOGIC_GENERATOR_VERSION: LogicGeneratorVersion = LOGIC_GENERATOR_VERSION_V2;

export function isLogicGeneratorVersion(value: unknown): value is LogicGeneratorVersion {
  return typeof value === 'string' && (LOGIC_GENERATOR_VERSIONS as readonly string[]).includes(value);
}
export const LOGIC_QUESTION_COUNT = 8;

export const LOGIC_SUBJECT = 'loogika' as const;
export const LOGIC_TOPIC = 'nuputamine';
export const LOGIC_CATEGORY = 'Nuputamine';

export function logicExerciseId(learner: Learner) {
  return `${learner}.logic.nuputamine`;
}

export function logicRunnerId(learner: Learner) {
  return `${learner}-logic`;
}

export function logicRoute(learner: Learner) {
  return `/${learner}/nuputamine`;
}

export type LogicPuzzleType = 'muster' | 'arvurida' | 'sudoku' | 'siil-kuhu' | 'siil-tee' | 'ei-sobi' | 'rida' | 'vordus';

export type LogicVisual =
  // A row of pictures or numbers; `gap` is the index shown as a question mark.
  | { kind: 'sequence'; items: string[]; gap: number; numeric: boolean }
  // A 3×3 or 4×4 grid, row by row; '' is an empty cell, `target` is the asked one.
  | { kind: 'grid'; size: 3 | 4; cells: string[]; target: number; boxes: boolean }
  // The hedgehog's map. `program` is drawn above the map when the question is
  // where it leads; `trace` is the right path, drawn once the child has answered.
  | { kind: 'path'; size: number; start: number; goal: number | null; marks: { cell: number; label: string }[]; program: string | null; trace: number[] }
  | { kind: 'clues'; scene: string; clues: string[] }
  | { kind: 'equations'; lines: string[] }
  | { kind: 'none' };

export type LogicOptionKind = 'symbol' | 'number' | 'letter' | 'text' | 'program';

export type LogicPuzzle = {
  id: string;
  type: LogicPuzzleType;
  level: 1 | 2 | 3;
  prompt: string;
  // The rule of the puzzle, shown smaller under the question.
  rule: string;
  visual: LogicVisual;
  options: string[];
  optionKind: LogicOptionKind;
  correctIndex: number;
  explanation: string;
};

const SYMBOLS = ['🔥', '💧', '🌙', '⭐', '🍄', '🌲', '💎', '🔑', '🐚', '⚡'] as const;

function joinEt(items: readonly string[]) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ja ${items[items.length - 1]}`;
}

function sample<T>(rng: RNG, items: readonly T[], count: number): T[] {
  return shuffleWithRng(rng, items).slice(0, count);
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type Draft = Omit<LogicPuzzle, 'id' | 'level'>;

// ---------- Muster (Kirsi): a repeating row of pictures ----------

const PATTERN_UNITS: Record<1 | 2 | 3, number[][]> = {
  1: [[0, 1], [0, 0, 1], [0, 1, 1]],
  2: [[0, 1, 2], [0, 0, 1, 1], [0, 1, 1, 2]],
  3: [[0, 0, 1, 2], [0, 1, 2, 2], [0, 1, 2, 1]]
};

function patternPuzzle(rng: RNG, level: 1 | 2 | 3): Draft {
  const unit = pickRandom(rng, PATTERN_UNITS[level]);
  const symbols = sample(rng, SYMBOLS, 3);
  const length = unit.length === 2 ? 7 : 8;
  const items = Array.from({ length }, (_, index) => symbols[unit[index % unit.length]]);
  const gap = level === 1 ? length - 1 : randomInt(rng, unit.length, length - 1);
  const answer = items[gap];
  const options = shuffleWithRng(rng, symbols);
  return {
    type: 'muster',
    prompt: 'Mis pilt käib küsimärgi kohale?',
    rule: 'Pildid korduvad kindla mustri järgi.',
    visual: { kind: 'sequence', items, gap, numeric: false },
    options,
    optionKind: 'symbol',
    correctIndex: options.indexOf(answer),
    explanation: `Muster kordub: ${unit.map((part) => symbols[part]).join(' ')}.`
  };
}

// ---------- Arvurida (Kiur): a row of numbers with a rule ----------

function numberOptions(rng: RNG, answer: number, near: number[], count: number): { options: string[]; correctIndex: number } {
  const picked = new Set<number>([answer]);
  for (const value of shuffleWithRng(rng, near)) {
    if (picked.size >= count) break;
    if (value > 0 && Number.isInteger(value)) picked.add(value);
  }
  for (let offset = 1; picked.size < count; offset += 1) {
    picked.add(answer + offset);
    if (picked.size < count && answer - offset > 0) picked.add(answer - offset);
  }
  const sorted = [...picked].sort((a, b) => a - b);
  return { options: sorted.map(String), correctIndex: sorted.indexOf(answer) };
}

function numberRowPuzzle(rng: RNG, level: 1 | 2 | 3): Draft {
  let values: number[];
  let explanation: string;
  let gap: number;
  let near: number[];
  const variant = randomInt(rng, 0, 2);

  if (level === 1) {
    const step = randomInt(rng, 3, 9);
    if (variant === 0) {
      const start = randomInt(rng, 50, 95);
      values = Array.from({ length: 6 }, (_, index) => start - index * step);
      explanation = `Iga arv on eelmisest ${step} võrra väiksem.`;
    } else {
      const start = randomInt(rng, 2, 25);
      values = Array.from({ length: 6 }, (_, index) => start + index * step);
      explanation = `Iga arv on eelmisest ${step} võrra suurem.`;
    }
    gap = 5;
    near = [values[gap] + 1, values[gap] - 1, values[gap] + step, values[gap] - step, values[gap] + 2];
  } else if (level === 2) {
    if (variant === 0) {
      const a = randomInt(rng, 2, 6);
      let b = randomInt(rng, 1, 5);
      if (b === a) b += 1;
      values = [randomInt(rng, 1, 12)];
      for (let index = 1; index < 7; index += 1) values.push(values[index - 1] + (index % 2 === 1 ? a : b));
      explanation = `Vaheldumisi liidetakse ${a} ja ${b}.`;
      gap = 6;
      near = [values[gap] + 1, values[gap] - 1, values[5] + a, values[gap] + a - b, values[gap] + 2];
    } else if (variant === 1) {
      values = [randomInt(rng, 2, 5)];
      for (let index = 1; index < 6; index += 1) values.push(values[index - 1] * 2);
      explanation = 'Iga arv on eelmisest kaks korda suurem.';
      gap = 5;
      near = [values[gap] - 2, values[gap] + 2, values[4] + values[3], values[gap] - values[2], values[gap] + 4];
    } else {
      const step = randomInt(rng, 4, 8);
      const start = randomInt(rng, 3, 20);
      values = Array.from({ length: 6 }, (_, index) => start + index * step);
      explanation = `Iga arv on eelmisest ${step} võrra suurem.`;
      gap = randomInt(rng, 2, 3);
      near = [values[gap] + 1, values[gap] - 1, values[gap] + 2, values[gap] - 2, values[gap] + step];
    }
  } else if (variant === 0) {
    const first = randomInt(rng, 1, 3);
    values = [randomInt(rng, 1, 9)];
    for (let index = 1; index < 7; index += 1) values.push(values[index - 1] + first + index - 1);
    const steps = Array.from({ length: 6 }, (_, index) => `+${first + index}`).join(', ');
    explanation = `Liidetav kasvab iga kord 1 võrra: ${steps}.`;
    gap = 6;
    near = [values[gap] + 1, values[gap] - 1, values[gap] - 2, values[5] + first + 4, values[gap] + 2];
  } else if (variant === 1) {
    values = [randomInt(rng, 2, 4)];
    for (let index = 1; index < 7; index += 1) values.push(index % 2 === 1 ? values[index - 1] * 2 : values[index - 1] - 1);
    explanation = 'Vaheldumisi korrutatakse 2-ga ja lahutatakse 1.';
    gap = 6;
    near = [values[gap] + 1, values[gap] - 1, values[5] * 2, values[gap] + 2, values[5] + 1];
  } else {
    const step = randomInt(rng, 2, 4);
    values = [randomInt(rng, 1, 6)];
    for (let index = 1; index < 7; index += 1) values.push(values[index - 1] + step * index);
    const steps = Array.from({ length: 6 }, (_, index) => `+${step * (index + 1)}`).join(', ');
    explanation = `Liidetav kasvab iga kord ${step} võrra: ${steps}.`;
    gap = 6;
    near = [values[gap] + 1, values[gap] - 1, values[gap] - step, values[gap] + step, values[5] + step * 5];
  }

  const { options, correctIndex } = numberOptions(rng, values[gap], near, 4);
  return {
    type: 'arvurida',
    prompt: 'Mis arv käib küsimärgi kohale?',
    rule: 'Arvud on reas kindla reegli järgi.',
    visual: { kind: 'sequence', items: values.map(String), gap, numeric: true },
    options,
    optionKind: 'number',
    correctIndex,
    explanation
  };
}

// ---------- Sudoku: 3×3 pictures (Kirsi), 4×4 numbers (Kiur) ----------

function latinSquare3(rng: RNG): number[] {
  const rows = shuffleWithRng(rng, [[0, 1, 2], [1, 2, 0], [2, 0, 1]]);
  const columns = shuffleWithRng(rng, [0, 1, 2]);
  return rows.flatMap((row) => columns.map((column) => row[column]));
}

function smallSudokuPuzzle(rng: RNG, level: 1 | 2 | 3): Draft {
  const symbols = sample(rng, SYMBOLS, 3);
  const solution = latinSquare3(rng);
  const target = randomInt(rng, 0, 8);
  const row = Math.floor(target / 3);
  const column = target % 3;
  const rowPeers = [0, 1, 2].filter((c) => c !== column).map((c) => row * 3 + c);
  const columnPeers = [0, 1, 2].filter((r) => r !== row).map((r) => r * 3 + column);
  const visible = new Set<number>();
  let explanation: string;
  const answer = symbols[solution[target]];

  if (level === 1) {
    rowPeers.forEach((cell) => visible.add(cell));
    explanation = `Samas reas on juba ${joinEt(rowPeers.map((cell) => symbols[solution[cell]]))}. Puudu on ${answer}.`;
  } else {
    const rowPeer = pickRandom(rng, rowPeers);
    // The column peer that shows the other missing picture.
    const columnPeer = columnPeers.find((cell) => solution[cell] !== solution[rowPeer])!;
    visible.add(rowPeer);
    visible.add(columnPeer);
    explanation = `Samas reas on ${symbols[solution[rowPeer]]} ja samas veerus ${symbols[solution[columnPeer]]}. Järele jääb ${answer}.`;
  }
  const others = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((cell) => cell !== target && !rowPeers.includes(cell) && !columnPeers.includes(cell));
  sample(rng, others, level === 3 ? 1 : 2).forEach((cell) => visible.add(cell));

  const options = shuffleWithRng(rng, symbols);
  return {
    type: 'sudoku',
    prompt: 'Mis pilt käib küsimärgi kohale?',
    rule: 'Igas reas ja igas veerus on iga pilt üks kord.',
    visual: { kind: 'grid', size: 3, cells: solution.map((value, cell) => (visible.has(cell) ? symbols[value] : '')), target, boxes: false },
    options,
    optionKind: 'symbol',
    correctIndex: options.indexOf(answer),
    explanation
  };
}

function sudoku4(rng: RNG): number[] {
  const base = [[1, 2, 3, 4], [3, 4, 1, 2], [2, 1, 4, 3], [4, 3, 2, 1]];
  const lineOrder = () => shuffleWithRng(rng, [0, 1]).flatMap((band) => shuffleWithRng(rng, [0, 1]).map((line) => band * 2 + line));
  const rows = lineOrder();
  const columns = lineOrder();
  const digits = shuffleWithRng(rng, [1, 2, 3, 4]);
  return rows.flatMap((row) => columns.map((column) => digits[base[row][column] - 1]));
}

function sudokuPuzzle(rng: RNG, level: 1 | 2 | 3): Draft {
  const solution = sudoku4(rng);
  const target = randomInt(rng, 0, 15);
  const row = Math.floor(target / 4);
  const column = target % 4;
  const inBox = (cell: number) => Math.floor(Math.floor(cell / 4) / 2) === Math.floor(row / 2) && Math.floor((cell % 4) / 2) === Math.floor(column / 2);
  const cells = Array.from({ length: 16 }, (_, cell) => cell).filter((cell) => cell !== target);
  const rowPeers = cells.filter((cell) => Math.floor(cell / 4) === row);
  const columnPeers = cells.filter((cell) => cell % 4 === column);
  // The one cell of the box that is in neither the row nor the column.
  const boxOnly = cells.filter((cell) => inBox(cell) && Math.floor(cell / 4) !== row && cell % 4 !== column);
  const peers = [...new Set([...rowPeers, ...columnPeers, ...boxOnly])];
  const answer = solution[target];
  const visible = new Set<number>();

  if (level === 1) {
    rowPeers.forEach((cell) => visible.add(cell));
  } else {
    // One shown peer for each of the three other digits, never all in one line,
    // so the child has to combine the row, the column and the box.
    for (;;) {
      visible.clear();
      for (const digit of [1, 2, 3, 4]) {
        if (digit !== answer) visible.add(pickRandom(rng, peers.filter((cell) => solution[cell] === digit)));
      }
      const chosen = [...visible];
      if (!chosen.every((cell) => rowPeers.includes(cell)) && !chosen.every((cell) => columnPeers.includes(cell))) break;
    }
  }

  const seenInRow = rowPeers.filter((cell) => visible.has(cell)).map((cell) => solution[cell]).sort((a, b) => a - b);
  const seenInColumn = columnPeers.filter((cell) => visible.has(cell)).map((cell) => solution[cell]).filter((digit) => !seenInRow.includes(digit)).sort((a, b) => a - b);
  const seenInBox = boxOnly.filter((cell) => visible.has(cell)).map((cell) => solution[cell]).filter((digit) => !seenInRow.includes(digit) && !seenInColumn.includes(digit));
  const parts: string[] = [];
  if (seenInRow.length) parts.push(`samas reas on ${joinEt(seenInRow.map(String))}`);
  if (seenInColumn.length) parts.push(`samas veerus ${parts.length ? '' : 'on '}${joinEt(seenInColumn.map(String))}`);
  if (seenInBox.length) parts.push(`samas paksu joonega ruudus ${parts.length ? '' : 'on '}${joinEt(seenInBox.map(String))}`);
  const explanation = `${capitalize(parts.join(', '))}. Järele jääb ${answer}.`;

  const others = cells.filter((cell) => !peers.includes(cell));
  sample(rng, others, level === 3 ? 3 : 5).forEach((cell) => visible.add(cell));

  return {
    type: 'sudoku',
    prompt: 'Mis arv käib küsimärgi kohale?',
    rule: 'Igas reas, igas veerus ja igas paksu joonega ruudus on arvud 1, 2, 3 ja 4 üks kord.',
    visual: { kind: 'grid', size: 4, cells: solution.map((value, cell) => (visible.has(cell) ? String(value) : '')), target, boxes: true },
    options: ['1', '2', '3', '4'],
    optionKind: 'number',
    correctIndex: answer - 1,
    explanation
  };
}

// ---------- Siil: the hedgehog follows arrow commands ----------

export type Direction = 'U' | 'D' | 'L' | 'R';
export type ProgramSegment = { times: number; steps: Direction[] };

// U+FE0E asks for the plain text arrow: without it iPhones draw some arrows
// as coloured emoji and others as text, in the same program.
const ARROWS: Record<Direction, string> = { U: '↑︎', D: '↓︎', L: '←︎', R: '→︎' };
const OPPOSITE: Record<Direction, Direction> = { U: 'D', D: 'U', L: 'R', R: 'L' };
const DIRECTIONS: Direction[] = ['U', 'D', 'L', 'R'];

export function formatProgram(program: readonly ProgramSegment[]): string {
  return program.map((segment) => {
    const steps = segment.steps.map((step) => ARROWS[step]).join(' ');
    return segment.times > 1 ? `${segment.times} × (${steps})` : steps;
  }).join(' ');
}

export function expandProgram(program: readonly ProgramSegment[]): Direction[] {
  return program.flatMap((segment) => Array.from({ length: segment.times }, () => segment.steps).flat());
}

// The cells the hedgehog visits (start first), or null when a step would leave
// the map or cross its own path.
export function walk(size: number, start: number, steps: readonly Direction[]): number[] | null {
  const path = [start];
  let row = Math.floor(start / size);
  let column = start % size;
  for (const step of steps) {
    if (step === 'U') row -= 1;
    else if (step === 'D') row += 1;
    else if (step === 'L') column -= 1;
    else column += 1;
    if (row < 0 || column < 0 || row >= size || column >= size) return null;
    const cell = row * size + column;
    if (path.includes(cell)) return null;
    path.push(cell);
  }
  return path;
}

function plainProgram(rng: RNG, length: number): ProgramSegment[] {
  const steps: Direction[] = [];
  while (steps.length < length) {
    const next = pickRandom(rng, DIRECTIONS);
    if (steps.length && OPPOSITE[steps[steps.length - 1]] === next) continue;
    steps.push(next);
  }
  return [{ times: 1, steps }];
}

function loopProgram(rng: RNG, level: 1 | 2 | 3): ProgramSegment[] {
  const loopBody = (): Direction[] => {
    const first = pickRandom(rng, DIRECTIONS);
    const second = pickRandom(rng, DIRECTIONS.filter((direction) => direction !== first && direction !== OPPOSITE[first]));
    return [first, second];
  };
  const single = (): ProgramSegment => ({ times: 1, steps: [pickRandom(rng, DIRECTIONS)] });
  const straight = (): ProgramSegment => ({ times: randomInt(rng, 2, 3), steps: [pickRandom(rng, DIRECTIONS)] });
  if (level === 1) return pickRandom(rng, [0, 1]) === 0 ? [straight(), straight()] : [{ times: 2, steps: loopBody() }, single()];
  if (level === 2) return pickRandom(rng, [0, 1]) === 0 ? [{ times: 2, steps: loopBody() }, straight()] : [straight(), { times: 2, steps: loopBody() }];
  return pickRandom(rng, [0, 1]) === 0
    ? [{ times: 2, steps: loopBody() }, single(), straight()]
    : [straight(), { times: randomInt(rng, 2, 3), steps: loopBody() }, single()];
}

type Route = { program: ProgramSegment[]; start: number; path: number[] };

function makeRoute(rng: RNG, size: number, build: () => ProgramSegment[]): Route {
  for (;;) {
    const program = build();
    const steps = expandProgram(program);
    const starts = shuffleWithRng(rng, Array.from({ length: size * size }, (_, cell) => cell));
    for (const start of starts) {
      const path = walk(size, start, steps);
      if (path) return { program, start, path };
    }
  }
}

function neighbours(size: number, cell: number): number[] {
  const row = Math.floor(cell / size);
  const column = cell % size;
  const result: number[] = [];
  if (row > 0) result.push(cell - size);
  if (row < size - 1) result.push(cell + size);
  if (column > 0) result.push(cell - 1);
  if (column < size - 1) result.push(cell + 1);
  return result;
}

const LOOP_RULE = 'Siil astub iga noolega ühe ruudu. Arv sulgude ees ütleb, mitu korda sulgudes olevaid samme teha.';

const MARK_LABELS = ['A', 'B', 'C', 'D'];

function hedgehogWherePuzzle(rng: RNG, level: 1 | 2 | 3, loops: boolean, v2 = false): Draft {
  const size = loops ? 5 : 4;
  const route = makeRoute(rng, size, () => (loops ? loopProgram(rng, level) : plainProgram(rng, level + 2)));
  const end = route.path[route.path.length - 1];
  const markCount = loops ? 4 : 3;
  // Wrong cells a child lands on by a typical slip: one step short, a loop done
  // only once, or simply a cell next to the right one.
  const slips: number[] = [route.path[route.path.length - 2]];
  if (loops) {
    const once = walk(size, route.start, route.program.flatMap((segment) => segment.steps));
    if (once) slips.push(once[once.length - 1]);
  }
  const candidates = [...slips, ...shuffleWithRng(rng, neighbours(size, end)), ...shuffleWithRng(rng, Array.from({ length: size * size }, (_, cell) => cell))];
  const marked: number[] = [end];
  if (v2) {
    // The letters go in reading order, so the right cell's place among the
    // marks decides its letter. Pick that place evenly (v1 made it B 60 % of
    // the time), still taking the typical slips first on each side.
    const pool = [...new Set(candidates)].filter((cell) => cell !== route.start && cell !== end);
    const before = pool.filter((cell) => cell < end);
    const after = pool.filter((cell) => cell > end);
    const wrong = markCount - 1;
    const rank = randomInt(rng, Math.max(0, wrong - after.length), Math.min(wrong, before.length));
    marked.push(...before.slice(0, rank), ...after.slice(0, wrong - rank));
  } else {
    for (const cell of candidates) {
      if (marked.length >= markCount) break;
      if (cell !== route.start && !marked.includes(cell)) marked.push(cell);
    }
  }
  // Letters go in reading order, so the letter itself says nothing.
  const marks = [...marked].sort((a, b) => a - b).map((cell, index) => ({ cell, label: MARK_LABELS[index] }));
  const answer = marks.find((mark) => mark.cell === end)!.label;
  const options = marks.map((mark) => mark.label);
  const spelled = expandProgram(route.program).map((step) => ARROWS[step]).join(' ');
  return {
    type: 'siil-kuhu',
    prompt: 'Kuhu siil jõuab?',
    rule: loops
      ? LOOP_RULE
      : 'Siil astub iga noolega ühe ruudu noole suunas.',
    visual: { kind: 'path', size, start: route.start, goal: null, marks, program: formatProgram(route.program), trace: route.path },
    options,
    optionKind: 'letter',
    correctIndex: options.indexOf(answer),
    explanation: loops
      ? `Lahti kirjutatult: ${spelled}. Siil jõuab ruutu ${answer}.`
      : v2 ? `Siil astub ${spelled} ja jõuab ruutu ${answer}.` : `Siil jõuab ruutu ${answer}.`
  };
}

function mutateProgram(rng: RNG, program: readonly ProgramSegment[]): ProgramSegment[] {
  const copy = program.map((segment) => ({ times: segment.times, steps: [...segment.steps] }));
  const segment = pickRandom(rng, copy);
  const choice = randomInt(rng, 0, 2);
  if (choice === 0 && segment.times > 1) {
    segment.times += segment.times === 2 ? 1 : -1;
  } else if (choice === 1 && segment.steps.length > 1) {
    segment.steps.reverse();
  } else {
    const index = randomInt(rng, 0, segment.steps.length - 1);
    segment.steps[index] = pickRandom(rng, DIRECTIONS.filter((direction) => direction !== segment.steps[index]));
  }
  return copy;
}

// v2: no wrong route passes over the apple on its way (a child who stops at
// the apple would be marked wrong), and the last wrong route is a different
// route altogether, so the options are not all one arrow apart. A map where
// such routes cannot be found is drawn again.
function hedgehogProgramPuzzleV2(rng: RNG, level: 1 | 2 | 3, loops: boolean): Draft {
  const size = loops ? 5 : 4;
  const build = () => (loops ? loopProgram(rng, level) : plainProgram(rng, level + 2));
  for (;;) {
    const route = makeRoute(rng, size, build);
    const goal = route.path[route.path.length - 1];
    const rightSteps = expandProgram(route.program);
    const correct = formatProgram(route.program);
    const texts = [correct];
    for (let attempt = 0; texts.length < 3 && attempt < 300; attempt += 1) {
      const fresh = texts.length === 2;
      const candidate = attempt < 40 && !fresh ? mutateProgram(rng, route.program) : build();
      const steps = expandProgram(candidate);
      const path = walk(size, route.start, steps);
      const text = formatProgram(candidate);
      if (!path || path.includes(goal) || texts.includes(text)) continue;
      if (fresh && arrowsApart(steps, rightSteps) < 2) continue;
      texts.push(text);
    }
    if (texts.length < 3) continue;
    const options = shuffleWithRng(rng, texts);
    return {
      type: 'siil-tee',
      prompt: 'Milline tee viib siili õunani?',
      rule: loops ? LOOP_RULE : 'Siil astub iga noolega ühe ruudu noole suunas.',
      visual: { kind: 'path', size, start: route.start, goal, marks: [], program: null, trace: route.path },
      options,
      optionKind: 'program',
      correctIndex: options.indexOf(correct),
      explanation: loops
        ? `Õige tee on ${correct}. Lahti kirjutatult: ${rightSteps.map((step) => ARROWS[step]).join(' ')}.`
        : `Õige tee on ${correct}.`
    };
  }
}

// How many arrows two step lists differ in (a different length counts as far).
function arrowsApart(a: readonly Direction[], b: readonly Direction[]) {
  if (a.length !== b.length) return Infinity;
  return a.filter((step, index) => step !== b[index]).length;
}

function hedgehogProgramPuzzle(rng: RNG, level: 1 | 2 | 3, loops: boolean): Draft {
  const size = loops ? 5 : 4;
  const build = () => (loops ? loopProgram(rng, level) : plainProgram(rng, level + 2));
  const route = makeRoute(rng, size, build);
  const goal = route.path[route.path.length - 1];
  const correct = formatProgram(route.program);
  const texts = [correct];
  // Wrong programs are real walks on this map that end somewhere else, so
  // each one can be tried out with a finger.
  for (let attempt = 0; texts.length < 3; attempt += 1) {
    const candidate = attempt < 40 ? mutateProgram(rng, route.program) : build();
    const path = walk(size, route.start, expandProgram(candidate));
    const text = formatProgram(candidate);
    if (path && path[path.length - 1] !== goal && !texts.includes(text)) texts.push(text);
  }
  const options = shuffleWithRng(rng, texts);
  return {
    type: 'siil-tee',
    prompt: 'Milline tee viib siili õunani?',
    rule: loops
      ? LOOP_RULE
      : 'Siil astub iga noolega ühe ruudu noole suunas.',
    visual: { kind: 'path', size, start: route.start, goal, marks: [], program: null, trace: route.path },
    options,
    optionKind: 'program',
    correctIndex: options.indexOf(correct),
    explanation: loops
      ? `Õige tee on ${correct}. Lahti kirjutatult: ${expandProgram(route.program).map((step) => ARROWS[step]).join(' ')}.`
      : `Õige tee on ${correct}.`
  };
}

// ---------- Mis ei sobi (Kirsi): the odd one out ----------

const ODD_GROUPS = [
  { plural: 'loomad', singular: 'loom', items: ['🐶', '🐱', '🐰', '🐻', '🦊', '🐭', '🐴', '🐮'] },
  { plural: 'puuviljad', singular: 'puuvili', items: ['🍎', '🍐', '🍌', '🍊', '🍋', '🍑', '🥝'] },
  { plural: 'sõidukid', singular: 'sõiduk', items: ['🚗', '🚌', '🚲', '🚂', '✈️', '🚢', '🚜'] },
  { plural: 'riided', singular: 'riideese', items: ['👕', '🧦', '🧤', '🧣', '👖', '🧥', '👗'] },
  { plural: 'pillid', singular: 'pill', items: ['🎸', '🎺', '🥁', '🎻', '🎹'] },
  { plural: 'tööriistad', singular: 'tööriist', items: ['🔨', '🪚', '🔧', '🪛'] }
] as const;

function oddOneOutPuzzle(rng: RNG): Draft {
  const [main, other] = sample(rng, ODD_GROUPS, 2);
  const odd = pickRandom(rng, other.items);
  const options = shuffleWithRng(rng, [...sample(rng, main.items, 3), odd]);
  return {
    type: 'ei-sobi',
    prompt: 'Mis ei sobi teiste hulka?',
    rule: 'Kolm pilti käivad kokku, üks mitte.',
    visual: { kind: 'none' },
    options,
    optionKind: 'symbol',
    correctIndex: options.indexOf(odd),
    explanation: `Teised on ${main.plural}, aga ${odd} on ${other.singular}.`
  };
}

// ---------- Rida: who walks where on the forest trail ----------

const ANIMALS = [
  { emoji: '🦊', name: 'rebane', genitive: 'rebase' },
  { emoji: '🐻', name: 'karu', genitive: 'karu' },
  { emoji: '🐰', name: 'jänes', genitive: 'jänese' },
  { emoji: '🦔', name: 'siil', genitive: 'siili' },
  { emoji: '🐺', name: 'hunt', genitive: 'hundi' },
  { emoji: '🐿️', name: 'orav', genitive: 'orava' },
  { emoji: '🦌', name: 'hirv', genitive: 'hirve' },
  { emoji: '🦡', name: 'mäger', genitive: 'mägra' }
] as const;

type Animal = (typeof ANIMALS)[number];
type Clue = { kind: 'first' | 'last' | 'notFirst' | 'notLast'; a: number } | { kind: 'rightBehind' | 'ahead'; a: number; b: number };

// `order[position]` is the animal walking at that position (0 = in front).
export function clueHolds(clue: Clue, order: readonly number[]): boolean {
  const position = (animal: number) => order.indexOf(animal);
  const last = order.length - 1;
  switch (clue.kind) {
    case 'first': return position(clue.a) === 0;
    case 'last': return position(clue.a) === last;
    case 'notFirst': return position(clue.a) !== 0;
    case 'notLast': return position(clue.a) !== last;
    case 'rightBehind': return position(clue.a) === position(clue.b) + 1;
    case 'ahead': return position(clue.a) < position(clue.b);
  }
}

// v2 draws each animal next to its name, so a child who is still learning to
// read can follow the clue by the pictures.
function clueText(clue: Clue, animals: readonly Animal[], pictures = false): string {
  const name = pictures ? `${animals[clue.a].emoji} ${capitalize(animals[clue.a].name)}` : capitalize(animals[clue.a].name);
  const other = (b: number) => (pictures ? `${animals[b].emoji} ${animals[b].genitive}` : animals[b].genitive);
  switch (clue.kind) {
    case 'first': return `${name} kõnnib kõige ees.`;
    case 'last': return `${name} kõnnib kõige taga.`;
    case 'notFirst': return `${name} ei kõnni kõige ees.`;
    case 'notLast': return `${name} ei kõnni kõige taga.`;
    case 'rightBehind': return `${name} kõnnib kohe ${other(clue.b)} taga.`;
    case 'ahead': return `${name} kõnnib ${other(clue.b)}st eespool.`;
  }
}

function permutations(count: number): number[][] {
  if (count === 1) return [[0]];
  return permutations(count - 1).flatMap((rest) => Array.from({ length: count }, (_, at) => [...rest.slice(0, at), count - 1, ...rest.slice(at)]));
}

function ordersMatching(clues: readonly Clue[], count: number): number[][] {
  return permutations(count).filter((order) => clues.every((clue) => clueHolds(clue, order)));
}

const ORDER_QUESTIONS = ['Kes kõnnib kõige ees?', 'Kes kõnnib teisena?', 'Kes kõnnib kolmandana?', 'Kes kõnnib kõige taga?'];

function orderRiddlePuzzle(rng: RNG, level: 1 | 2 | 3, count: 3 | 4, pictures = false): Draft {
  const animals = sample(rng, ANIMALS, count);
  const order = shuffleWithRng(rng, Array.from({ length: count }, (_, index) => index));
  const indexes = Array.from({ length: count }, (_, index) => index);
  const all: Clue[] = [];
  for (const a of indexes) {
    for (const kind of ['first', 'last', 'notFirst', 'notLast'] as const) all.push({ kind, a });
    for (const b of indexes) {
      if (a === b) continue;
      all.push({ kind: 'rightBehind', a, b });
      // «X kõnnib Y-st eespool» is the harder sentence; Kirsi gets the simpler ones.
      if (count === 4) all.push({ kind: 'ahead', a, b });
    }
  }
  const trueClues = all.filter((clue) => clueHolds(clue, order));
  const clueCount = count === 3 ? 2 : 3;
  const asked = count === 3 ? [0, 3] : level === 1 ? [0, 3] : [0, 1, 2, 3];

  for (;;) {
    const clues = sample(rng, trueClues, clueCount);
    // Exactly one order fits, and every clue is needed for it.
    if (ordersMatching(clues, count).length !== 1) continue;
    if (clues.some((_, skip) => ordersMatching(clues.filter((__, index) => index !== skip), count).length === 1)) continue;
    // Ask about a place no clue states outright.
    const open = asked.filter((question) => {
      if (question === 0) return !clues.some((clue) => clue.kind === 'first');
      if (question === 3) return !clues.some((clue) => clue.kind === 'last');
      return true;
    });
    if (!open.length) continue;
    const question = pickRandom(rng, open);
    const position = question === 3 ? count - 1 : question;
    const answer = order[position];
    const optionOrder = shuffleWithRng(rng, indexes);
    const label = (animal: number) => `${animals[animal].emoji} ${animals[animal].name}`;
    return {
      type: 'rida',
      prompt: ORDER_QUESTIONS[question],
      rule: 'Loe vihjed läbi ja mõtle välja, mis järjekorras loomad kõnnivad.',
      visual: { kind: 'clues', scene: 'Loomad kõnnivad metsarajal üksteise järel.', clues: clues.map((clue) => clueText(clue, animals, pictures)) },
      options: optionOrder.map(label),
      optionKind: 'text',
      correctIndex: optionOrder.indexOf(answer),
      explanation: `Loomad kõnnivad nii: ${joinEt(order.map(label))}.`
    };
  }
}

// ---------- Võrdus: every picture hides a number ----------

function equationPuzzle(rng: RNG, level: 1 | 2 | 3, learner: Learner, pickOptions = numberOptions): Draft {
  const [x, y, z] = sample(rng, ['🍎', '🍐', '🔑', '💎', '🍄', '⭐', '🐚'], 3);
  let lines: string[];
  let asked: string;
  let answer: number;
  let near: number[];
  let explanation: string;

  if (learner === 'kirsi') {
    const a = randomInt(rng, 1, level === 1 ? 5 : 4);
    if (level === 1) {
      lines = [`${x} + ${x} = ${a * 2}`];
      asked = x;
      answer = a;
      near = [a * 2, a + 1, a - 1];
      explanation = `${a} + ${a} = ${a * 2}, seega ${x} on ${a}.`;
    } else if (level === 2) {
      let b = randomInt(rng, 1, 10 - a);
      if (b === a) b = b < 10 - a ? b + 1 : b - 1;
      lines = [`${x} + ${x} = ${a * 2}`, `${x} + ${y} = ${a + b}`];
      asked = y;
      answer = b;
      near = [a, a + b, b + 1, b - 1];
      explanation = `${x} on ${a}, sest ${a} + ${a} = ${a * 2}. Siis ${y} on ${a + b} − ${a} = ${b}.`;
    } else {
      const b = randomInt(rng, 1, 5);
      const c = randomInt(rng, 1, 10 - b);
      lines = [`${x} + ${x} = ${a * 2}`, `${x} + ${y} = ${a + b}`, `${y} + ${z} = ${b + c}`];
      asked = z;
      answer = c;
      near = [a, b, b + c, c + 1, c - 1];
      explanation = `${x} on ${a} ja ${y} on ${b}. Siis ${z} on ${b + c} − ${b} = ${c}.`;
    }
    const { options, correctIndex } = pickOptions(rng, answer, near, 3);
    return {
      type: 'vordus',
      prompt: `Mis arv on ${asked}?`,
      rule: 'Sama pilt tähendab alati sama arvu.',
      visual: { kind: 'equations', lines },
      options,
      optionKind: 'number',
      correctIndex,
      explanation
    };
  }

  const a = randomInt(rng, 6, 15);
  let b = randomInt(rng, 4, 18);
  if (b === a) b += 1;
  if (level === 1) {
    lines = [`${x} + ${x} = ${a * 2}`, `${x} + ${y} = ${a + b}`];
    asked = y;
    answer = b;
    near = [a, b + 1, b - 1, b + 2, a + b - a * 2];
    explanation = `${x} on ${a}, sest ${a} + ${a} = ${a * 2}. Siis ${y} on ${a + b} − ${a} = ${b}.`;
  } else if (level === 2) {
    let c = randomInt(rng, 3, 20);
    if (c === a || c === b) c += 2;
    lines = [`${x} + ${x} + ${x} = ${a * 3}`, `${x} + ${y} = ${a + b}`, `${y} + ${z} = ${b + c}`];
    asked = z;
    answer = c;
    near = [a, b, c + 1, c - 1, c + 2];
    explanation = `${x} on ${a}, sest ${a} + ${a} + ${a} = ${a * 3}. Siis ${y} on ${a + b} − ${a} = ${b} ja ${z} on ${b + c} − ${b} = ${c}.`;
  } else {
    lines = [`${x} + ${x} + ${y} = ${a * 2 + b}`, `${x} + ${y} = ${a + b}`];
    asked = y;
    answer = b;
    near = [a, b + 1, b - 1, a + b - b * 2, b + 2];
    explanation = `Esimeses reas on üks ${x} rohkem kui teises, seega ${x} on ${a * 2 + b} − ${a + b} = ${a}. Siis ${y} on ${a + b} − ${a} = ${b}.`;
  }
  const { options, correctIndex } = pickOptions(rng, answer, near, 4);
  return {
    type: 'vordus',
    prompt: `Mis arv on ${asked}?`,
    rule: 'Sama pilt tähendab alati sama arvu.',
    visual: { kind: 'equations', lines },
    options,
    optionKind: 'number',
    correctIndex,
    explanation
  };
}

// ---------- logic-2026-12b ----------
// The v2 versions of the puzzles that changed. v1's functions above stay as
// they were so its seeds replay unchanged.

// Number options with the answer at an even place among them: v1 sorted the
// options around the answer, so it was the 2nd of four over half the time.
// `exclude`: numbers already shown in the puzzle, never offered as wrong ones.
function numberOptionsV2(rng: RNG, answer: number, near: number[], count: number, exclude: readonly number[] = []): { options: string[]; correctIndex: number } {
  const usable = (value: number) => value > 0 && Number.isInteger(value) && value !== answer && !exclude.includes(value);
  const pool = [...new Set(near)].filter(usable);
  const below = shuffleWithRng(rng, pool.filter((value) => value < answer));
  const above = shuffleWithRng(rng, pool.filter((value) => value > answer));
  for (let value = answer - 1; value > 0 && below.length < count; value -= 1) if (usable(value) && !below.includes(value)) below.push(value);
  for (let value = answer + 1; above.length < count; value += 1) if (usable(value) && !above.includes(value)) above.push(value);
  const rank = randomInt(rng, 0, Math.min(count - 1, below.length));
  const sorted = [...below.slice(0, rank), answer, ...above.slice(0, count - 1 - rank)].sort((a, b) => a - b);
  return { options: sorted.map(String), correctIndex: sorted.indexOf(answer) };
}

// Every unit uses all three pictures, so every option is in the row (v1's
// two-picture rows made the third option an easy cross-out).
const PATTERN_UNITS_V2: Record<1 | 2 | 3, number[][]> = {
  1: [[0, 1, 2]],
  2: [[0, 0, 1, 2], [0, 1, 1, 2], [0, 1, 2, 2]],
  3: [[0, 1, 2, 1], [0, 1, 0, 2], [0, 1, 2, 0]]
};

function patternPuzzleV2(rng: RNG, level: 1 | 2 | 3): Draft {
  const unit = pickRandom(rng, PATTERN_UNITS_V2[level]);
  const symbols = sample(rng, SYMBOLS, 3);
  const length = 8;
  const items = Array.from({ length }, (_, index) => symbols[unit[index % unit.length]]);
  // The whole unit is shown before the gap; the gap is not always last.
  const gap = randomInt(rng, unit.length, length - 1);
  const answer = items[gap];
  const options = shuffleWithRng(rng, symbols);
  return {
    type: 'muster',
    prompt: 'Mis pilt käib küsimärgi kohale?',
    rule: 'Pildid korduvad kindla mustri järgi.',
    visual: { kind: 'sequence', items, gap, numeric: false },
    options,
    optionKind: 'symbol',
    correctIndex: options.indexOf(answer),
    explanation: `Muster kordub: ${unit.map((part) => symbols[part]).join(' ')}.`
  };
}

function numberRowPuzzleV2(rng: RNG, level: 1 | 2 | 3): Draft {
  let values: number[];
  let explanation: string;
  let gap: number;
  let near: number[];
  const variant = randomInt(rng, 0, 2);

  if (level === 1) {
    const step = randomInt(rng, 3, 9);
    if (variant === 0) {
      const start = randomInt(rng, 50, 95);
      values = Array.from({ length: 6 }, (_, index) => start - index * step);
      explanation = `Iga arv on eelmisest ${step} võrra väiksem.`;
      gap = 5;
    } else if (variant === 1) {
      const start = randomInt(rng, 2, 25);
      values = Array.from({ length: 6 }, (_, index) => start + index * step);
      explanation = `Iga arv on eelmisest ${step} võrra suurem.`;
      gap = 5;
    } else {
      // The same steps with the gap inside the row (v1 had this at level 2).
      const start = randomInt(rng, 3, 20);
      values = Array.from({ length: 6 }, (_, index) => start + index * step);
      explanation = `Iga arv on eelmisest ${step} võrra suurem.`;
      gap = randomInt(rng, 2, 3);
    }
    near = [values[gap] + 1, values[gap] - 1, values[gap] + 2, values[gap] - 2, values[gap] + step + 1, values[gap] - step + 1];
  } else if (level === 2) {
    if (variant === 0) {
      const a = randomInt(rng, 2, 6);
      let b = randomInt(rng, 1, 5);
      if (b === a) b += 1;
      values = [randomInt(rng, 1, 12)];
      for (let index = 1; index < 7; index += 1) values.push(values[index - 1] + (index % 2 === 1 ? a : b));
      explanation = `Vaheldumisi liidetakse ${a} ja ${b}.`;
      gap = 6;
      near = [values[gap] + 1, values[gap] - 1, values[5] + a, values[gap] + a - b, values[gap] + 2];
    } else if (variant === 1) {
      values = [randomInt(rng, 2, 5)];
      for (let index = 1; index < 6; index += 1) values.push(values[index - 1] * 2);
      explanation = 'Iga arv on eelmisest kaks korda suurem.';
      gap = 5;
      near = [values[gap] - 2, values[gap] + 2, values[4] + values[3], values[gap] - values[2], values[gap] + 4];
    } else {
      // Up and down: add one number, take away another.
      const a = randomInt(rng, 5, 9);
      const b = randomInt(rng, 2, a - 2);
      values = [randomInt(rng, 3, 15)];
      for (let index = 1; index < 7; index += 1) values.push(values[index - 1] + (index % 2 === 1 ? a : -b));
      explanation = `Vaheldumisi liidetakse ${a} ja lahutatakse ${b}.`;
      gap = 6;
      near = [values[5] + a, values[gap] + 1, values[gap] - 1, values[5] + b, values[gap] + 2];
    }
  } else if (variant === 0) {
    const first = randomInt(rng, 1, 3);
    values = [randomInt(rng, 1, 9)];
    for (let index = 1; index < 7; index += 1) values.push(values[index - 1] + first + index - 1);
    const steps = Array.from({ length: 6 }, (_, index) => `+${first + index}`).join(', ');
    explanation = `Liidetav kasvab iga kord 1 võrra: ${steps}.`;
    gap = 6;
    near = [values[gap] + 1, values[gap] - 1, values[gap] - 2, values[5] + first + 4, values[gap] + 2];
  } else if (variant === 1) {
    values = [randomInt(rng, 2, 4)];
    for (let index = 1; index < 7; index += 1) values.push(index % 2 === 1 ? values[index - 1] * 2 : values[index - 1] - 1);
    explanation = 'Vaheldumisi korrutatakse 2-ga ja lahutatakse 1.';
    gap = 6;
    near = [values[gap] + 1, values[gap] - 1, values[5] * 2, values[gap] + 2, values[5] + 1];
  } else {
    const step = randomInt(rng, 2, 4);
    values = [randomInt(rng, 1, 6)];
    for (let index = 1; index < 7; index += 1) values.push(values[index - 1] + step * index);
    const steps = Array.from({ length: 6 }, (_, index) => `+${step * (index + 1)}`).join(', ');
    explanation = `Liidetav kasvab iga kord ${step} võrra: ${steps}.`;
    gap = 6;
    near = [values[gap] + 1, values[gap] - 1, values[gap] - step, values[gap] + step, values[5] + step * 5];
  }

  const shown = values.filter((_, index) => index !== gap);
  const { options, correctIndex } = numberOptionsV2(rng, values[gap], near, 4, shown);
  return {
    type: 'arvurida',
    prompt: 'Mis arv käib küsimärgi kohale?',
    rule: 'Arvud on reas kindla reegli järgi.',
    visual: { kind: 'sequence', items: values.map(String), gap, numeric: true },
    options,
    optionKind: 'number',
    correctIndex,
    explanation
  };
}

// Levels 1 and 2 as in v1. Level 3 takes two steps: the asked cell's row shows
// one picture, and the row's other empty cell is found from its own column.
function smallSudokuPuzzleV2(rng: RNG, level: 1 | 2 | 3): Draft {
  if (level < 3) return smallSudokuPuzzle(rng, level);
  const symbols = sample(rng, SYMBOLS, 3);
  const solution = latinSquare3(rng);
  const target = randomInt(rng, 0, 8);
  const row = Math.floor(target / 3);
  const column = target % 3;
  const [shownPeer, hiddenPeer] = shuffleWithRng(rng, [0, 1, 2].filter((c) => c !== column).map((c) => row * 3 + c));
  const hiddenColumn = hiddenPeer % 3;
  const helpers = [0, 1, 2].filter((r) => r !== row).map((r) => r * 3 + hiddenColumn);
  const visible = new Set<number>([shownPeer, ...helpers]);
  const answer = symbols[solution[target]];
  const options = shuffleWithRng(rng, symbols);
  return {
    type: 'sudoku',
    prompt: 'Mis pilt käib küsimärgi kohale?',
    rule: 'Igas reas ja igas veerus on iga pilt üks kord.',
    visual: { kind: 'grid', size: 3, cells: solution.map((value, cell) => (visible.has(cell) ? symbols[value] : '')), target, boxes: false },
    options,
    optionKind: 'symbol',
    correctIndex: options.indexOf(answer),
    explanation: `Samas reas teise tühja ruudu veerus on juba ${joinEt(helpers.map((cell) => symbols[solution[cell]]))}, seega sinna käib ${symbols[solution[hiddenPeer]]}. Siis on reas ${symbols[solution[shownPeer]]} ja ${symbols[solution[hiddenPeer]]}. Järele jääb ${answer}.`
  };
}

// The same equations as v1, with the answer at an even place among the options.
function equationPuzzleV2(rng: RNG, level: 1 | 2 | 3, learner: Learner): Draft {
  return equationPuzzle(rng, level, learner, numberOptionsV2);
}

type OddGroup = { plural: string; singular: string; items: readonly string[] };

// «Sõiduk» is a road vehicle; a plane or a ship is a «sõiduvahend».
const ODD_GROUPS_V2: readonly OddGroup[] = ODD_GROUPS.map((group) => (group.plural === 'sõidukid' ? { ...group, plural: 'sõiduvahendid', singular: 'sõiduvahend' } : group));

// Levels 2 and 3 pick the stranger from a neighbouring group, so it takes a
// closer look than a dog among the fruit.
const CLOSE_ODD_PAIRS: readonly (readonly [OddGroup, OddGroup])[] = [
  [
    { plural: 'puuviljad', singular: 'puuvili', items: ['🍎', '🍐', '🍌', '🍊', '🍋', '🍑', '🥝'] },
    { plural: 'köögiviljad', singular: 'köögivili', items: ['🥕', '🥦', '🥒', '🥔', '🧅', '🥬'] }
  ],
  [
    { plural: 'riided', singular: 'riideese', items: ['👕', '🧣', '👖', '🧥', '👗'] },
    { plural: 'jalanõud', singular: 'jalanõu', items: ['👟', '👢', '🥾', '👠', '👞'] }
  ]
];

function oddOneOutPuzzleV2(rng: RNG, level: 1 | 2 | 3): Draft {
  const [main, other] = level === 1 ? sample(rng, ODD_GROUPS_V2, 2) : shuffleWithRng(rng, pickRandom(rng, CLOSE_ODD_PAIRS));
  const odd = pickRandom(rng, other.items);
  const options = shuffleWithRng(rng, [...sample(rng, main.items, 3), odd]);
  return {
    type: 'ei-sobi',
    prompt: 'Mis ei sobi teiste hulka?',
    rule: 'Kolm pilti käivad kokku, üks mitte.',
    visual: { kind: 'none' },
    options,
    optionKind: 'symbol',
    correctIndex: options.indexOf(odd),
    explanation: `Teised on ${main.plural}, aga ${odd} on ${other.singular}.`
  };
}

// ---------- Session ----------

const TYPES_BY_LEARNER: Record<Learner, LogicPuzzleType[]> = {
  kirsi: ['muster', 'sudoku', 'siil-kuhu', 'siil-tee', 'ei-sobi', 'rida', 'vordus'],
  kiur: ['arvurida', 'sudoku', 'siil-kuhu', 'siil-tee', 'rida', 'vordus']
};

function buildPuzzle(rng: RNG, learner: Learner, type: LogicPuzzleType, level: 1 | 2 | 3, version: LogicGeneratorVersion = LOGIC_GENERATOR_VERSION_V1): Draft {
  const kiur = learner === 'kiur';
  if (version === LOGIC_GENERATOR_VERSION_V2) {
    switch (type) {
      case 'muster': return patternPuzzleV2(rng, level);
      case 'arvurida': return numberRowPuzzleV2(rng, level);
      case 'sudoku': return kiur ? sudokuPuzzle(rng, level) : smallSudokuPuzzleV2(rng, level);
      case 'siil-kuhu': return hedgehogWherePuzzle(rng, level, kiur, true);
      case 'siil-tee': return hedgehogProgramPuzzleV2(rng, level, kiur);
      case 'ei-sobi': return oddOneOutPuzzleV2(rng, level);
      case 'rida': return orderRiddlePuzzle(rng, level, kiur ? 4 : 3, true);
      case 'vordus': return equationPuzzleV2(rng, level, learner);
    }
  }
  switch (type) {
    case 'muster': return patternPuzzle(rng, level);
    case 'arvurida': return numberRowPuzzle(rng, level);
    case 'sudoku': return kiur ? sudokuPuzzle(rng, level) : smallSudokuPuzzle(rng, level);
    case 'siil-kuhu': return hedgehogWherePuzzle(rng, level, kiur);
    case 'siil-tee': return hedgehogProgramPuzzle(rng, level, kiur);
    case 'ei-sobi': return oddOneOutPuzzle(rng);
    case 'rida': return orderRiddlePuzzle(rng, level, kiur ? 4 : 3);
    case 'vordus': return equationPuzzle(rng, level, learner);
  }
}

const HEDGEHOG_TYPES: readonly LogicPuzzleType[] = ['siil-kuhu', 'siil-tee'];

// The order of puzzle kinds in a round. v1 repeated the first kinds of the
// shuffle, which could make three of eight puzzles hedgehog ones. v2 fills the
// extra places with other kinds and never puts the same kind twice in a row.
function sessionTypes(learner: Learner, seed: number, count: number, version: LogicGeneratorVersion): LogicPuzzleType[] {
  const rng = seededRng(seed);
  const types = shuffleWithRng(rng, TYPES_BY_LEARNER[learner]);
  if (version === LOGIC_GENERATOR_VERSION_V1) return Array.from({ length: count }, (_, index) => types[index % types.length]);
  const others = types.filter((type) => !HEDGEHOG_TYPES.includes(type));
  const extras = Array.from({ length: Math.max(0, count - types.length) }, (_, index) => others[index % others.length]);
  for (;;) {
    const order = shuffleWithRng(rng, [...types, ...extras]).slice(0, count);
    if (order.every((type, index) => index === 0 || order[index - 1] !== type)) return order;
  }
}

// The puzzles get harder along the way: the first three are level 1, the next
// three level 2 and the rest level 3. Every type comes up before any repeats
// (v1) or at least once in the round (v2).
export function generateLogicSession(learner: Learner, seed: number, count = LOGIC_QUESTION_COUNT, version: LogicGeneratorVersion = LOGIC_GENERATOR_VERSION): LogicPuzzle[] {
  const types = sessionTypes(learner, seed, count, version);
  return Array.from({ length: count }, (_, index) => {
    const type = types[index];
    const level = (index < 3 ? 1 : index < 6 ? 2 : 3) as 1 | 2 | 3;
    const draft = buildPuzzle(seededRng(seed + (index + 1) * 7919), learner, type, level, version);
    return { id: `${index + 1}-${type}`, level, ...draft };
  });
}
