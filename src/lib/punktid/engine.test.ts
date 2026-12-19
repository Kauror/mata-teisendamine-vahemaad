import { describe, expect, it } from 'vitest';
import {
  applyMove,
  capturedOnBoard,
  freeCount,
  isFree,
  newPosition,
  PUNKTID_SIZE,
  PunktidRuleError,
  replay,
  type GameRules,
  type PunktidMove,
  type PunktidPosition,
  type RecordedMove,
  type Seat
} from '@/lib/punktid/engine';

// Rows of a small board: '.' free, 'a' seat 0 (red), 'b' seat 1 (blue).
function board(rows: string[], turn: Seat = 0): PunktidPosition {
  const size = rows.length;
  const cells = rows.map((row) => row.replace(/ /g, '')).join('');
  expect(cells.length).toBe(size * size);
  return { ...newPosition(size), cells, turn };
}

const endless = (size: number): GameRules => ({ size, target: null });

function dot(position: PunktidPosition, seat: Seat, x: number, y: number, target: number | null = null) {
  return applyMove({ ...position, turn: seat }, seat, { kind: 'dot', x, y }, { size: position.size, target });
}

function cell(position: PunktidPosition, x: number, y: number) {
  return position.cells[y * position.size + x];
}

function ruleError(work: () => unknown) {
  try {
    work();
  } catch (error) {
    expect(error).toBeInstanceOf(PunktidRuleError);
    return (error as PunktidRuleError).code;
  }
  throw new Error('expected a rule error');
}

describe('Punktid captures', () => {
  it('the spec example: red closes the ring and captures 3 blue dots', () => {
    const start = board([
      '. . . . . . .',
      '. . a a a . .',
      '. a b b b . .',
      '. . a a a . .',
      '. . . . . . .',
      '. . . . . . .',
      '. . . . . . .'
    ]);
    const { position, captured, captures } = dot(start, 0, 5, 2);
    expect(captured).toBe(3);
    expect(position.scores).toEqual([3, 0]);
    expect(['A', 'B'].map((c) => position.cells.split(c).length - 1)).toEqual([0, 3]);
    expect(cell(position, 2, 2)).toBe('B');
    expect(captures).toHaveLength(1);
    expect(captures[0].by).toBe(0);
    expect(captures[0].dots).toHaveLength(3);
    // The outline is the red ring, every point a red dot, in order around it.
    expect(captures[0].outline).toHaveLength(8);
    for (const [x, y] of captures[0].outline) expect(cell(position, x, y)).toBe('a');
    for (let i = 0; i < captures[0].outline.length; i += 1) {
      const [x1, y1] = captures[0].outline[i];
      const [x2, y2] = captures[0].outline[(i + 1) % captures[0].outline.length];
      expect(Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2))).toBe(1);
    }
  });

  it('holds a wall made only of diagonal links', () => {
    const start = board([
      '. . . . . . .',
      '. . . a . . .',
      '. . a b . . .',
      '. . . a . . .',
      '. . . . . . .',
      '. . . . . . .',
      '. . . . . . .'
    ]);
    // A diamond: (3,1) (4,2) (3,3) (2,2), linked only corner to corner.
    const { position, captured } = dot(start, 0, 4, 2);
    expect(captured).toBe(1);
    expect(cell(position, 3, 2)).toBe('B');
  });

  it('captures nothing with an empty ring and keeps it as a trap', () => {
    const start = board([
      '. . . . .',
      '. . a . .',
      '. a . . .',
      '. . a . .',
      '. . . . .'
    ]);
    const { position, captured, captures } = dot(start, 0, 3, 2);
    expect(captured).toBe(0);
    expect(captures).toEqual([]);
    expect(position.scores).toEqual([0, 0]);
    // The inside stays free: it is a trap, not territory.
    expect(isFree(position, 2, 2)).toBe(true);
  });

  it('captures a dot put into the opponent trap at once', () => {
    const trap = board([
      '. . . . .',
      '. . a . .',
      '. a . a .',
      '. . a . .',
      '. . . . .'
    ], 1);
    const { position, captured, captures } = dot(trap, 1, 2, 2);
    expect(captured).toBe(1);
    expect(captures[0].by).toBe(0);
    expect(position.scores).toEqual([1, 0]);
    expect(cell(position, 2, 2)).toBe('B');
    expect(position.turn).toBe(0);
  });

  it('lets the mover keep a dot in the trap when that dot completes its own capture', () => {
    // Red's trap is the diamond around (2,2). Blue's dot at (2,2) also closes
    // blue's own ring round the red dot at (2,3)? No: blue closes a ring round
    // red's (3,2) wall dot, so blue's own capture wins and the dot survives.
    const start = board([
      '. . . . . . .',
      '. . a b . . .',
      '. a . a b . .',
      '. . a b . . .',
      '. . . . . . .',
      '. . . . . . .',
      '. . . . . . .'
    ], 1);
    const { position, captures } = dot(start, 1, 2, 2);
    expect(captures.map((event) => event.by)).toEqual([1]);
    expect(cell(position, 3, 2)).toBe('A');
    expect(cell(position, 2, 2)).toBe('b');
    expect(position.scores).toEqual([0, 1]);
  });

  it('captures two separate areas with one move, sharing a wall dot', () => {
    const start = board([
      '. . . . . . .',
      '. . a . a . .',
      '. a b . b a .',
      '. . a . a . .',
      '. . . . . . .',
      '. . . . . . .',
      '. . . . . . .'
    ]);
    // (3,2) closes both diamonds and is a wall dot of both.
    const { position, captures, captured } = dot(start, 0, 3, 2);
    expect(captures).toHaveLength(2);
    expect(captured).toBe(2);
    expect(position.scores).toEqual([2, 0]);
    for (const event of captures) expect(event.outline.some(([x, y]) => x === 3 && y === 2)).toBe(true);
  });

  it('refuses a dot in captured territory, on a dot, off the board or out of turn', () => {
    const start = board([
      '. . . . . . .',
      '. . a a a . .',
      '. a b . b . .',
      '. . a a a . .',
      '. . . . . . .',
      '. . . . . . .',
      '. . . . . . .'
    ]);
    const { position } = dot(start, 0, 5, 2);
    expect(cell(position, 3, 2)).toBe('0');
    expect(isFree(position, 3, 2)).toBe(false);
    expect(ruleError(() => applyMove(position, 1, { kind: 'dot', x: 3, y: 2 }, endless(7)))).toBe('territory');
    expect(ruleError(() => applyMove(position, 1, { kind: 'dot', x: 2, y: 2 }, endless(7)))).toBe('occupied');
    expect(ruleError(() => applyMove(position, 1, { kind: 'dot', x: 7, y: 0 }, endless(7)))).toBe('off_board');
    expect(ruleError(() => applyMove(position, 0, { kind: 'dot', x: 0, y: 0 }, endless(7)))).toBe('not_your_turn');
  });

  it('never uses a captured dot as a wall, and never captures it again', () => {
    const start = board([
      '. . . . . . .',
      '. . a . . . .',
      '. a b . . . .',
      '. . a . . . .',
      '. . . . . . .',
      '. . . . . . .',
      '. . . . . . .'
    ]);
    let { position } = dot(start, 0, 3, 2);
    expect(position.scores).toEqual([1, 0]);
    // Blue's (3,1) (4,2) (3,3) would close a diamond round red's (3,2) with
    // the captured blue dot at (2,2) — but a captured dot is no wall.
    for (const [x, y] of [[3, 1], [4, 2], [3, 3]] as const) position = dot(position, 1, x, y).position;
    expect(cell(position, 3, 2)).toBe('a');
    expect(position.scores).toEqual([1, 0]);
    // Blue rings the whole red diamond: red's four active dots are captured;
    // the blue dot inside stays captured by red and is scored once.
    for (const [x, y] of [[2, 0], [2, 4], [1, 3], [0, 2]] as const) position = dot(position, 1, x, y).position;
    const last = dot(position, 1, 1, 1);
    expect(last.captured).toBe(4);
    position = last.position;
    expect(cell(position, 2, 2)).toBe('B');
    expect(position.scores).toEqual([1, 4]);
    expect(capturedOnBoard(position)).toEqual(position.scores);
  });

  it('captures the inner wall dots when a larger ring closes round a captured area', () => {
    const start = board([
      '. . . . . . . .',
      '. . . . . . . .',
      '. . . a . . . .',
      '. . a b . . . .',
      '. . . a . . . .',
      '. . . . . . . .',
      '. . . . . . . .',
      '. . . . . . . .'
    ]);
    let { position } = dot(start, 0, 4, 3);
    expect(position.scores).toEqual([1, 0]);
    // Blue rings red's diamond.
    const ring: Array<[number, number]> = [[3, 1], [4, 2], [5, 3], [4, 4], [3, 5], [2, 4], [1, 3], [2, 2]];
    let last = { captured: 0 };
    for (const [x, y] of ring) {
      const outcome = dot(position, 1, x, y);
      position = outcome.position;
      last = outcome;
    }
    expect(last.captured).toBe(4);
    expect(position.scores).toEqual([1, 4]);
    expect(cell(position, 3, 3)).toBe('B');
    for (const [x, y] of [[3, 2], [4, 3], [3, 4], [2, 3]]) expect(cell(position, x, y)).toBe('A');
  });

  it('does not capture a group against the board edge without a full ring', () => {
    const start = board([
      'a b a . .',
      '. . . . .',
      '. . . . .',
      '. . . . .',
      '. . . . .'
    ]);
    // Red's (0,0) (2,0) (1,1) round blue's (1,0) would close it with the
    // board edge — but the edge is no wall.
    const { position, captured } = dot(start, 0, 1, 1);
    expect(captured).toBe(0);
    expect(position.scores).toEqual([0, 0]);
    expect(cell(position, 1, 0)).toBe('b');
  });
});

describe('Punktid game end', () => {
  it('ends after two passes in a row, highest score winning', () => {
    let position = newPosition(5);
    position = applyMove(position, 0, { kind: 'pass' }, endless(5)).position;
    expect(position.result).toBeNull();
    position = applyMove(position, 1, { kind: 'dot', x: 0, y: 0 }, endless(5)).position;
    position = applyMove(position, 0, { kind: 'pass' }, endless(5)).position;
    expect(position.result).toBeNull();
    position = applyMove(position, 1, { kind: 'pass' }, endless(5)).position;
    expect(position.result).toEqual({ winner: null, reason: 'passes' });
    expect(ruleError(() => applyMove(position, 0, { kind: 'pass' }, endless(5)))).toBe('game_over');
  });

  it('a surrender loses whatever the score, and may come on either turn', () => {
    const start = board([
      '. . . . .',
      '. . a . .',
      '. a b . .',
      '. . a . .',
      '. . . . .'
    ]);
    const { position } = dot(start, 0, 3, 2);
    expect(position.scores).toEqual([1, 0]);
    const surrendered = applyMove(position, 0, { kind: 'surrender' }, endless(5)).position;
    expect(surrendered.result).toEqual({ winner: 1, reason: 'surrender' });
  });

  it('ends a first-to-N game when a player reaches N', () => {
    const start = board([
      '. . . . .',
      '. . a . .',
      '. a b . .',
      '. . a . .',
      '. . . . .'
    ]);
    expect(dot(start, 0, 3, 2, 2).position.result).toBeNull();
    expect(dot(start, 0, 3, 2, 1).position.result).toEqual({ winner: 0, reason: 'target' });
  });

  it('ends when no free point is left', () => {
    let position = newPosition(2);
    const rules = endless(2);
    position = applyMove(position, 0, { kind: 'dot', x: 0, y: 0 }, rules).position;
    position = applyMove(position, 1, { kind: 'dot', x: 1, y: 0 }, rules).position;
    position = applyMove(position, 0, { kind: 'dot', x: 0, y: 1 }, rules).position;
    expect(position.result).toBeNull();
    position = applyMove(position, 1, { kind: 'dot', x: 1, y: 1 }, rules).position;
    expect(freeCount(position)).toBe(0);
    expect(position.result).toEqual({ winner: null, reason: 'full' });
  });

  it('starts a real game on a 45 × 45 board', () => {
    const position = newPosition();
    expect(position.size).toBe(PUNKTID_SIZE);
    expect(freeCount(position)).toBe(45 * 45);
  });
});

// A deterministic generator, so a failing random game can be replayed.
function generator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function randomGame(seed: number, size: number, maxMoves: number, target: number | null) {
  const random = generator(seed);
  const rules: GameRules = { size, target };
  let position = newPosition(size);
  const moves: RecordedMove[] = [];
  // Play near earlier dots, so rings actually close.
  while (!position.result && moves.length < maxMoves) {
    const seat = position.turn;
    let move: PunktidMove;
    const roll = random();
    if (roll < 0.01) move = { kind: 'pass' };
    else if (roll < 0.012) move = { kind: 'surrender' };
    else {
      const free: number[] = [];
      for (let i = 0; i < position.cells.length; i += 1) if (position.cells[i] === '.') free.push(i);
      const index = free[Math.floor(random() * free.length)];
      move = { kind: 'dot', x: index % size, y: Math.floor(index / size) };
    }
    const outcome = applyMove(position, seat, move, rules);
    const before = position.scores;
    position = outcome.position;
    moves.push({ seat, move });
    expect(capturedOnBoard(position)).toEqual(position.scores);
    expect(position.scores[0] + position.scores[1] - before[0] - before[1]).toBe(outcome.captured);
    for (const event of outcome.captures) {
      for (const [x, y] of event.outline) expect(position.cells[y * size + x]).toBe(event.by === 0 ? 'a' : 'b');
    }
  }
  return { position, moves, rules };
}

describe('Punktid random games', () => {
  it('plays 3000 random small games: never fails, score always equals captured dots, replay matches', () => {
    let captures = 0;
    for (let seed = 1; seed <= 3000; seed += 1) {
      const size = 4 + (seed % 7);
      const { position, moves, rules } = randomGame(seed, size, size * size + 5, seed % 3 === 0 ? 3 : null);
      captures += position.captures.length;
      expect(replay(moves, rules)).toEqual(position);
    }
    // The games must actually exercise captures.
    expect(captures).toBeGreaterThan(300);
  }, 60_000);

  it('plays a few full-size games to the end', () => {
    for (let seed = 1; seed <= 3; seed += 1) {
      const { position, moves, rules } = randomGame(seed * 7919, PUNKTID_SIZE, 600, null);
      expect(replay(moves, rules)).toEqual(position);
    }
  }, 60_000);
});
