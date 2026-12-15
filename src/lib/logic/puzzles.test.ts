import { describe, expect, it } from 'vitest';
import {
  generateLogicSession as generateSession,
  LOGIC_GENERATOR_VERSION,
  LOGIC_GENERATOR_VERSION_V1,
  LOGIC_GENERATOR_VERSION_V2,
  LOGIC_GENERATOR_VERSIONS,
  LOGIC_QUESTION_COUNT,
  type LogicGeneratorVersion,
  type LogicPuzzle
} from '@/lib/logic/puzzles';
import capabilities from '@/lib/offline/capabilities.json';
import { recomputeScore } from '@/lib/server/attempts/scoreVerifier';
import type { Learner } from '@/lib/shared/types';

const LEARNERS: Learner[] = ['kirsi', 'kiur'];
const SEEDS = Array.from({ length: 400 }, (_, index) => 1_764_900_000_000 + index * 7_654_321);

// Picture-free text: v2 draws the animals' pictures in the trail clues.
const PICTURE = /\p{Extended_Pictographic}\uFE0F? /gu;



const ARROW_STEP: Record<string, [number, number]> = { '↑': [-1, 0], '↓': [1, 0], '←': [0, -1], '→': [0, 1] };

// Reads a program as a child would: "2 × (→ ↓) ↑" becomes → ↓ → ↓ ↑.
function expandText(program: string): string[] {
  const steps: string[] = [];
  const pattern = /(\d+) × \(([^)]+)\)|([↑↓←→])/g;
  for (const match of program.replace(/︎/g, '').matchAll(pattern)) {
    if (match[3]) steps.push(match[3]);
    else for (let turn = 0; turn < Number(match[1]); turn += 1) steps.push(...match[2].split(' '));
  }
  return steps;
}

function endOf(size: number, start: number, program: string): number | null {
  let row = Math.floor(start / size);
  let column = start % size;
  for (const step of expandText(program)) {
    row += ARROW_STEP[step][0];
    column += ARROW_STEP[step][1];
    if (row < 0 || column < 0 || row >= size || column >= size) return null;
  }
  return row * size + column;
}

for (const version of LOGIC_GENERATOR_VERSIONS) {
const generateLogicSession = (learner: Learner, seed: number) => generateSession(learner, seed, LOGIC_QUESTION_COUNT, version);
function all(learner: Learner): LogicPuzzle[] {
  return SEEDS.flatMap((seed) => generateLogicSession(learner, seed));
}
const v2 = version === LOGIC_GENERATOR_VERSION_V2;

describe(`Nuputamine puzzle generator (${version})`, () => {
  it('is deterministic: the same seed gives the same session', () => {
    for (const learner of LEARNERS) {
      expect(generateLogicSession(learner, 123456)).toEqual(generateLogicSession(learner, 123456));
      expect(generateLogicSession(learner, 123456)).not.toEqual(generateLogicSession(learner, 123457));
    }
  });

  it('gives every session eight puzzles with unique ids, one right option and no repeated options', () => {
    for (const learner of LEARNERS) {
      for (const seed of SEEDS) {
        const session = generateLogicSession(learner, seed);
        expect(session).toHaveLength(LOGIC_QUESTION_COUNT);
        expect(new Set(session.map((puzzle) => puzzle.id)).size).toBe(LOGIC_QUESTION_COUNT);
        for (const puzzle of session) {
          expect(puzzle.options.length).toBeGreaterThanOrEqual(3);
          expect(puzzle.options.length).toBeLessThanOrEqual(4);
          expect(new Set(puzzle.options).size).toBe(puzzle.options.length);
          expect(puzzle.correctIndex).toBeGreaterThanOrEqual(0);
          expect(puzzle.correctIndex).toBeLessThan(puzzle.options.length);
          expect(puzzle.prompt.endsWith('?')).toBe(true);
          expect(puzzle.explanation).not.toMatch(/undefined|NaN/);
        }
      }
    }
  });

  it('gives each child their own kinds of puzzles, every kind in every session', () => {
    const kirsi = new Set(all('kirsi').map((puzzle) => puzzle.type));
    const kiur = new Set(all('kiur').map((puzzle) => puzzle.type));
    expect([...kirsi].sort()).toEqual(['ei-sobi', 'muster', 'rida', 'siil-kuhu', 'siil-tee', 'sudoku', 'vordus']);
    expect([...kiur].sort()).toEqual(['arvurida', 'rida', 'siil-kuhu', 'siil-tee', 'sudoku', 'vordus']);
    for (const seed of SEEDS.slice(0, 50)) {
      expect(new Set(generateLogicSession('kiur', seed).map((puzzle) => puzzle.type)).size).toBe(6);
      expect(new Set(generateLogicSession('kirsi', seed).map((puzzle) => puzzle.type)).size).toBe(7);
    }
  });

  it('sudoku: the shown cells leave exactly the right answer for the asked cell', () => {
    for (const learner of LEARNERS) {
      for (const puzzle of all(learner).filter((item) => item.type === 'sudoku')) {
        if (puzzle.visual.kind !== 'grid') throw new Error('sudoku without a grid');
        const { size, cells, target, boxes } = puzzle.visual;
        expect(cells).toHaveLength(size * size);
        expect(cells[target]).toBe('');
        const row = Math.floor(target / size);
        const column = target % size;
        const seen = new Set<string>();
        cells.forEach((value, cell) => {
          if (!value || cell === target) return;
          const sameRow = Math.floor(cell / size) === row;
          const sameColumn = cell % size === column;
          const sameBox = boxes && Math.floor(Math.floor(cell / size) / 2) === Math.floor(row / 2) && Math.floor((cell % size) / 2) === Math.floor(column / 2);
          if (sameRow || sameColumn || sameBox) seen.add(value);
        });
        const left = puzzle.options.filter((option) => !seen.has(option));
        if (v2 && size === 3 && puzzle.level === 3) {
          // Two steps: the row's other empty cell is fixed by its own column.
          const other = [0, 1, 2].map((c) => row * 3 + c).find((cell) => cell !== target && !cells[cell])!;
          const fromColumn = puzzle.options.filter((option) => ![0, 1, 2].some((r) => cells[r * 3 + (other % 3)] === option));
          expect(fromColumn).toHaveLength(1);
          seen.add(fromColumn[0]);
          expect(puzzle.options.filter((option) => !seen.has(option))).toEqual([puzzle.options[puzzle.correctIndex]]);
        } else {
          expect(left).toEqual([puzzle.options[puzzle.correctIndex]]);
        }
        // No line of the shown grid repeats a value.
        for (let line = 0; line < size; line += 1) {
          const rowValues = cells.slice(line * size, line * size + size).filter(Boolean);
          const columnValues = cells.filter((_, cell) => cell % size === line).filter(Boolean);
          expect(new Set(rowValues).size).toBe(rowValues.length);
          expect(new Set(columnValues).size).toBe(columnValues.length);
        }
      }
    }
  });

  it('hedgehog: the program leads to the right cell and the wrong options do not', () => {
    for (const learner of LEARNERS) {
      for (const puzzle of all(learner)) {
        if (puzzle.visual.kind !== 'path') continue;
        const { size, start, goal, marks, program, trace } = puzzle.visual;
        const end = trace[trace.length - 1];
        expect(trace[0]).toBe(start);
        expect(new Set(trace).size).toBe(trace.length);
        if (puzzle.type === 'siil-kuhu') {
          expect(endOf(size, start, program!)).toBe(end);
          expect(marks.map((mark) => mark.label)).toEqual(puzzle.options);
          expect(marks.find((mark) => mark.label === puzzle.options[puzzle.correctIndex])!.cell).toBe(end);
          expect(marks.some((mark) => mark.cell === start)).toBe(false);
          expect(new Set(marks.map((mark) => mark.cell)).size).toBe(marks.length);
        } else {
          expect(goal).toBe(end);
          puzzle.options.forEach((option, index) => {
            const reached = endOf(size, start, option);
            expect(reached).not.toBeNull();
            expect(reached === goal).toBe(index === puzzle.correctIndex);
          });
        }
        if (learner === 'kiur') expect(puzzle.type === 'siil-kuhu' ? program : puzzle.options[puzzle.correctIndex]).toContain('×');
        else expect(puzzle.options.join(' ') + (program ?? '')).not.toContain('×');
      }
    }
  });

  it('pattern rows repeat their unit and number rows keep their answer among the options', () => {
    for (const puzzle of all('kirsi').filter((item) => item.type === 'muster')) {
      if (puzzle.visual.kind !== 'sequence') throw new Error('pattern without a row');
      expect(puzzle.visual.items[puzzle.visual.gap]).toBe(puzzle.options[puzzle.correctIndex]);
      expect(puzzle.visual.items.length).toBeLessThanOrEqual(8);
    }
    for (const puzzle of all('kiur').filter((item) => item.type === 'arvurida')) {
      if (puzzle.visual.kind !== 'sequence') throw new Error('number row without a row');
      expect(puzzle.visual.items[puzzle.visual.gap]).toBe(puzzle.options[puzzle.correctIndex]);
      expect(puzzle.visual.items.every((item) => Number(item) > 0)).toBe(true);
      expect(puzzle.options.every((option) => Number(option) > 0)).toBe(true);
    }
  });

  it('equations: the hidden numbers fit every line', () => {
    for (const learner of LEARNERS) {
      for (const puzzle of all(learner).filter((item) => item.type === 'vordus').slice(0, 80)) {
        if (puzzle.visual.kind !== 'equations') throw new Error('equation without lines');
        const asked = puzzle.prompt.replace('Mis arv on ', '').replace('?', '');
        const answer = Number(puzzle.options[puzzle.correctIndex]);
        // Solve by trying every value for up to three pictures.
        const pictures = [...new Set(puzzle.visual.lines.flatMap((line) => line.split(' = ')[0].split(' + ')))];
        const solutions: number[] = [];
        const assign = (index: number, values: Record<string, number>) => {
          if (index === pictures.length) {
            const fits = puzzle.visual.kind === 'equations' && puzzle.visual.lines.every((line) => {
              const [left, right] = line.split(' = ');
              return left.split(' + ').reduce((sum, picture) => sum + values[picture], 0) === Number(right);
            });
            if (fits) solutions.push(values[asked]);
            return;
          }
          for (let value = 0; value <= 24; value += 1) assign(index + 1, { ...values, [pictures[index]]: value });
        };
        assign(0, {});
        expect(new Set(solutions)).toEqual(new Set([answer]));
        if (learner === 'kirsi') expect(puzzle.visual.lines.every((line) => Number(line.split(' = ')[1]) <= 10)).toBe(true);
      }
    }
  });

  it('trail riddles: the clues fit exactly one order and the explanation states it', () => {
    for (const learner of LEARNERS) {
      const riddles = all(learner).filter((item) => item.type === 'rida');
      expect(riddles.length).toBeGreaterThan(100);
      for (const puzzle of riddles) {
        if (puzzle.visual.kind !== 'clues') throw new Error('riddle without clues');
        const names = puzzle.options.map((option) => option.split(' ')[1]);
        if (v2) expect(puzzle.visual.clues.every((clue) => /^\p{Extended_Pictographic}/u.test(clue))).toBe(true);
        expect(names).toHaveLength(learner === 'kirsi' ? 3 : 4);
        const stated = puzzle.explanation.replace('Loomad kõnnivad nii: ', '').replace('.', '').split(/, | ja /).map((part) => part.split(' ')[1]);
        expect([...stated].sort()).toEqual([...names].sort());
        // Check each clue sentence against the stated order by its own wording.
        const position = (word: string) => stated.findIndex((name) => word.toLowerCase().startsWith(name.slice(0, 3)));
        for (const clue of puzzle.visual.clues) {
          const words = clue.replace(PICTURE, '').replace('.', '').split(' ');
          const subject = position(words[0]);
          expect(subject).toBeGreaterThanOrEqual(0);
          if (clue.includes('ei kõnni kõige ees')) expect(subject).not.toBe(0);
          else if (clue.includes('ei kõnni kõige taga')) expect(subject).not.toBe(stated.length - 1);
          else if (clue.includes('kõige ees')) expect(subject).toBe(0);
          else if (clue.includes('kõige taga')) expect(subject).toBe(stated.length - 1);
          else if (clue.includes('kohe')) expect(subject).toBe(position(words[3]) + 1);
          else if (clue.includes('eespool')) expect(subject).toBeLessThan(position(words[2]));
          else throw new Error(`unknown clue: ${clue}`);
        }
        const question = puzzle.prompt;
        const asked = question.includes('kõige ees') ? 0 : question.includes('teisena') ? 1 : question.includes('kolmandana') ? 2 : stated.length - 1;
        expect(puzzle.options[puzzle.correctIndex].split(' ')[1]).toBe(stated[asked]);
      }
    }
  });

  it('odd one out: three of a kind and one stranger', () => {
    for (const puzzle of all('kirsi').filter((item) => item.type === 'ei-sobi')) {
      expect(puzzle.options).toHaveLength(4);
      expect(puzzle.explanation).toContain(puzzle.options[puzzle.correctIndex]);
    }
  });
});

}

// QA 2026-12-15: what logic-2026-12b changed.
describe('Nuputamine logic-2026-12b', () => {
  const v2All = (learner: Learner) => SEEDS.flatMap((seed) => generateSession(learner, seed, LOGIC_QUESTION_COUNT, LOGIC_GENERATOR_VERSION_V2));
  const steps = (program: string) => expandText(program).join('');
  const cellsOf = (size: number, start: number, program: string) => {
    const path = [start];
    let row = Math.floor(start / size);
    let column = start % size;
    for (const step of expandText(program)) {
      row += ARROW_STEP[step][0];
      column += ARROW_STEP[step][1];
      path.push(row * size + column);
    }
    return path;
  };

  it('no wrong hedgehog route passes over the apple, and one wrong route is not a one-arrow change', () => {
    for (const learner of LEARNERS) {
      for (const puzzle of v2All(learner).filter((item) => item.type === 'siil-tee')) {
        if (puzzle.visual.kind !== 'path') throw new Error('route without a map');
        const { size, start, goal } = puzzle.visual;
        const right = steps(puzzle.options[puzzle.correctIndex]);
        const wrong = puzzle.options.filter((_, index) => index !== puzzle.correctIndex);
        for (const option of wrong) expect(cellsOf(size, start, option)).not.toContain(goal);
        const differences = wrong.map((option) => {
          const other = steps(option);
          if (other.length !== right.length) return Infinity;
          return [...other].filter((step, index) => step !== right[index]).length;
        });
        expect(Math.max(...differences)).toBeGreaterThan(1);
      }
    }
  });

  it('puts the right number or letter at every place about as often', () => {
    const share = (puzzles: LogicPuzzle[]) => {
      const counts = new Map<number, number>();
      for (const puzzle of puzzles) counts.set(puzzle.correctIndex, (counts.get(puzzle.correctIndex) ?? 0) + 1);
      return [...counts.values()].map((count) => count / puzzles.length);
    };
    const kiur = v2All('kiur');
    const kirsi = v2All('kirsi');
    for (const puzzles of [kiur.filter((item) => item.type === 'arvurida'), kiur.filter((item) => item.type === 'vordus'), kiur.filter((item) => item.type === 'siil-kuhu')]) {
      const shares = share(puzzles);
      expect(shares).toHaveLength(4);
      for (const part of shares) { expect(part).toBeGreaterThan(0.15); expect(part).toBeLessThan(0.36); }
    }
    for (const puzzles of [kirsi.filter((item) => item.type === 'siil-kuhu'), kirsi.filter((item) => item.type === 'vordus')]) {
      const shares = share(puzzles);
      expect(shares).toHaveLength(3);
      for (const part of shares) { expect(part).toBeGreaterThan(0.2); expect(part).toBeLessThan(0.46); }
    }
  });

  it('offers no number that is already shown in the row, and every Muster option is in the row', () => {
    for (const puzzle of v2All('kiur').filter((item) => item.type === 'arvurida')) {
      if (puzzle.visual.kind !== 'sequence') throw new Error('number row without a row');
      const { items, gap } = puzzle.visual;
      // A wrong option is never a number already shown (the answer itself may
      // repeat one, in an up-and-down row).
      for (const option of puzzle.options.filter((_, index) => index !== puzzle.correctIndex)) expect(items.filter((_, index) => index !== gap)).not.toContain(option);
    }
    for (const puzzle of v2All('kirsi').filter((item) => item.type === 'muster')) {
      if (puzzle.visual.kind !== 'sequence') throw new Error('pattern without a row');
      const { items, gap } = puzzle.visual;
      for (const option of puzzle.options) expect(items.filter((_, index) => index !== gap)).toContain(option);
      expect(gap).toBeGreaterThanOrEqual(3);
    }
  });

  it('repeats no hedgehog kind, never the same kind twice in a row', () => {
    for (const learner of LEARNERS) {
      for (const seed of SEEDS) {
        const types = generateSession(learner, seed, LOGIC_QUESTION_COUNT, LOGIC_GENERATOR_VERSION_V2).map((puzzle) => puzzle.type);
        expect(types.filter((type) => type === 'siil-kuhu')).toHaveLength(1);
        expect(types.filter((type) => type === 'siil-tee')).toHaveLength(1);
        types.forEach((type, index) => { if (index) expect(type).not.toBe(types[index - 1]); });
      }
    }
  });

  it('spells out Kirsi\'s hedgehog steps and says «sõiduvahend», not «sõiduk»', () => {
    const kirsi = v2All('kirsi');
    for (const puzzle of kirsi.filter((item) => item.type === 'siil-kuhu')) expect(puzzle.explanation).toMatch(/^Siil astub [↑↓←→]/);
    for (const puzzle of kirsi.filter((item) => item.type === 'ei-sobi')) expect(puzzle.explanation).not.toMatch(/sõiduk\b|sõidukid/);
  });

  it('is the version new runs and both logic runners use', () => {
    expect(LOGIC_GENERATOR_VERSION).toBe(LOGIC_GENERATOR_VERSION_V2);
    for (const runner of capabilities.runners.filter((item) => item.runnerId.endsWith('-logic'))) expect(runner.generatorVersion).toBe(LOGIC_GENERATOR_VERSION);
  });
});

describe('Nuputamine server scoring', () => {
  const attempt = (learner: Learner, seed: number, answers: (puzzle: LogicPuzzle, index: number) => string, version: LogicGeneratorVersion = LOGIC_GENERATOR_VERSION) => {
    const session = generateSession(learner, seed, LOGIC_QUESTION_COUNT, version);
    return {
      runnerId: `${learner}-logic`, learner, subject: 'loogika', topic: 'nuputamine', category: 'Nuputamine', difficulty: 'Lihtne',
      generatorVersion: version, seed, questionIds: session.map((puzzle) => puzzle.id),
      questions: session.map((puzzle, index) => ({ id: puzzle.id, question: puzzle.prompt, userAnswer: answers(puzzle, index), isCorrect: true }))
    };
  };

  it('replays the session from the seed and ignores the client isCorrect flags', () => {
    for (const learner of LEARNERS) {
      const verified = recomputeScore(attempt(learner, 99, (puzzle, index) => puzzle.options[index < 5 ? puzzle.correctIndex : (puzzle.correctIndex + 1) % puzzle.options.length]));
      expect(verified.score).toBe(5);
      expect(verified.questionCount).toBe(LOGIC_QUESTION_COUNT);
    }
  });

  it('still scores a run made with logic-2026-12 by that version', () => {
    for (const learner of LEARNERS) {
      const verified = recomputeScore(attempt(learner, 4242, (puzzle) => puzzle.options[puzzle.correctIndex], LOGIC_GENERATOR_VERSION_V1));
      expect(verified.score).toBe(LOGIC_QUESTION_COUNT);
    }
  });

  it('keeps the regenerated puzzle, not the phone\'s copy, for the result screens', () => {
    const honest = attempt('kiur', 77, (puzzle) => puzzle.options[puzzle.correctIndex]);
    const forged = { ...honest, questions: honest.questions.map((question) => ({ ...question, choiceOptions: ['x'], explanation: 'forged' })) };
    const verified = recomputeScore(forged);
    const session = generateSession('kiur', 77);
    expect(verified.canonicalQuestions?.[0]).toMatchObject({ choiceOptions: session[0].options, explanation: session[0].explanation, correctAnswer: session[0].correctIndex, logicVisual: session[0].visual });
  });

  it('rejects another seed\'s puzzles, a short run and an unknown generator version', () => {
    const honest = attempt('kiur', 99, (puzzle) => puzzle.options[puzzle.correctIndex]);
    expect(() => recomputeScore({ ...honest, generatorVersion: 'logic-0' })).toThrow();
    expect(() => recomputeScore({ ...honest, questionIds: honest.questionIds.slice(0, 3), questions: honest.questions.slice(0, 3) })).toThrow();
    expect(() => recomputeScore({ ...honest, questions: honest.questions.map((question) => ({ ...question, question: 'forged' })) })).toThrow();
  });
});

// The generated text for a few fixed seeds, so an accidental change to what a
// seed produces (which would mis-score phones' unsynced runs) fails here.
describe('Nuputamine generator fingerprint (logic-2026-12)', () => {
  it('matches the recorded sessions', () => {
    expect(generateSession('kirsi', 20261205, LOGIC_QUESTION_COUNT, LOGIC_GENERATOR_VERSION_V1)).toMatchSnapshot();
    expect(generateSession('kiur', 20261205, LOGIC_QUESTION_COUNT, LOGIC_GENERATOR_VERSION_V1)).toMatchSnapshot();
  });
});

describe('Nuputamine generator fingerprint (logic-2026-12b)', () => {
  it('matches the recorded sessions', () => {
    expect(generateSession('kirsi', 20261215, LOGIC_QUESTION_COUNT, LOGIC_GENERATOR_VERSION_V2)).toMatchSnapshot();
    expect(generateSession('kiur', 20261215, LOGIC_QUESTION_COUNT, LOGIC_GENERATOR_VERSION_V2)).toMatchSnapshot();
  });
});
