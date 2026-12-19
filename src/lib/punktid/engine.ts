// Punktid (Dots): the rules engine. Pure code — no database, no screen. The
// server uses it as the referee, the board uses it to know which points are
// free, and a computer opponent can use it later.
//
// Rules (KO, 19.12.2026; plan "Dots (Punktid) multiplayer game plan"):
// - The board is 45 × 45 intersections. A turn is one dot on a free point, or
//   a pass. A dot never moves.
// - A wall is a chain of one player's ACTIVE dots linked horizontally,
//   vertically or diagonally. The board edge is not a wall.
// - After a dot, the mover's walls are checked: a flood from the board edge
//   through every non-wall point, stepping only horizontally and vertically
//   (so diagonal wall links hold), leaves the enclosed points unreached. They
//   split into separate areas.
// - An enclosed area holding at least one active opponent dot is captured:
//   those dots turn inactive and score 1 each for the mover, and the area's
//   empty points become the mover's territory, where nobody may place again.
//   An enclosed area with no active opponent dot is not captured (a trap).
// - If the move captured nothing, the opponent's walls are checked: an area
//   the opponent encloses that holds the new dot is captured by the opponent
//   at once. The mover's own capture is checked first and wins.
// - One move can capture several areas; a wall dot can serve several. A
//   larger ring captures every active dot inside, inner wall dots included.
// - A captured dot is never freed, never a wall again, and its point stays
//   with whoever scored it.
// - The game ends when a player reaches the target (first-to-N mode), after
//   two passes in a row, when no free point is left, or by surrender (a loss
//   whatever the score). Most captured dots wins; equal is a draw.

export const PUNKTID_SIZE = 45;
export const MAX_TARGET = 999;

export type Seat = 0 | 1;
export type PunktidMove = { kind: 'dot'; x: number; y: number } | { kind: 'pass' } | { kind: 'surrender' };
export type EndReason = 'target' | 'passes' | 'full' | 'surrender';
export type GameRules = {
  size: number;
  // null: endless; otherwise first to this many captured dots.
  target: number | null;
};

// One captured area, for drawing and for effects. `outline` is the ring of
// the capturer's dots around the area as an ordered polygon of [x, y]
// points; `dots` are the opponent dots this capture turned inactive (point
// indexes, y * size + x).
export type CaptureEvent = {
  by: Seat;
  move: number;
  outline: Array<[number, number]>;
  dots: number[];
  // Number of points inside the outline (dots and territory).
  area: number;
};

export type PunktidResult = { winner: Seat | null; reason: EndReason };

// The whole state of a game. `cells` has one character per intersection,
// row by row:
//   '.' free   'a' / 'b' active dot of seat 0 / 1
//   'A' / 'B'  captured dot of seat 0 / 1 (scored by the other seat)
//   '0' / '1'  empty point inside seat 0's / 1's captured area (blocked)
export type PunktidPosition = {
  size: number;
  cells: string;
  turn: Seat;
  // Moves made so far (dots, passes and a surrender all count).
  moveCount: number;
  passesInRow: number;
  scores: [number, number];
  captures: CaptureEvent[];
  lastDot: { x: number; y: number; seat: Seat } | null;
  result: PunktidResult | null;
};

export type MoveOutcome = { position: PunktidPosition; captures: CaptureEvent[]; captured: number };

export type PunktidRuleCode = 'game_over' | 'not_your_turn' | 'off_board' | 'occupied' | 'territory' | 'invalid_move';

export class PunktidRuleError extends Error {
  constructor(readonly code: PunktidRuleCode, message: string) {
    super(message);
  }
}

const EMPTY = 0;
const DOT = [1, 2] as const; // active dot of seat 0 / 1
const CAPTURED = [3, 4] as const; // captured dot of seat 0 / 1
const TERRITORY = [5, 6] as const; // blocked point of seat 0 / 1
const CHARS = ['.', 'a', 'b', 'A', 'B', '0', '1'];
const CODES: Record<string, number> = { '.': 0, a: 1, b: 2, A: 3, B: 4, '0': 5, '1': 6 };

export function other(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

export function rulesFor(target: number | null): GameRules {
  return { size: PUNKTID_SIZE, target };
}

export function newPosition(size = PUNKTID_SIZE): PunktidPosition {
  return {
    size,
    cells: '.'.repeat(size * size),
    turn: 0,
    moveCount: 0,
    passesInRow: 0,
    scores: [0, 0],
    captures: [],
    lastDot: null,
    result: null
  };
}

function decode(cells: string): Uint8Array {
  const board = new Uint8Array(cells.length);
  for (let i = 0; i < cells.length; i += 1) {
    const code = CODES[cells[i]];
    if (code === undefined) throw new Error(`Punktid: unknown cell '${cells[i]}'`);
    board[i] = code;
  }
  return board;
}

function encode(board: Uint8Array): string {
  let text = '';
  for (let i = 0; i < board.length; i += 1) text += CHARS[board[i]];
  return text;
}

export function isFree(position: PunktidPosition, x: number, y: number): boolean {
  if (!onBoard(position.size, x, y)) return false;
  return position.cells[y * position.size + x] === '.';
}

export function freeCount(position: PunktidPosition): number {
  let count = 0;
  for (const char of position.cells) if (char === '.') count += 1;
  return count;
}

function onBoard(size: number, x: number, y: number) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < size && y < size;
}

// The areas the given seat's active dots enclose: each a list of point
// indexes, 4-connected, none touching the edge flood.
function enclosedAreas(board: Uint8Array, size: number, seat: Seat): number[][] {
  const wall = DOT[seat];
  const reached = new Uint8Array(board.length);
  const stack: number[] = [];
  const seed = (index: number) => {
    if (!reached[index] && board[index] !== wall) {
      reached[index] = 1;
      stack.push(index);
    }
  };
  for (let i = 0; i < size; i += 1) {
    seed(i);
    seed((size - 1) * size + i);
    seed(i * size);
    seed(i * size + size - 1);
  }
  flood(stack, reached, size, (index) => board[index] !== wall);

  const areas: number[][] = [];
  const seen = new Uint8Array(board.length);
  for (let start = 0; start < board.length; start += 1) {
    if (reached[start] || seen[start] || board[start] === wall) continue;
    const area: number[] = [];
    const queue = [start];
    seen[start] = 1;
    while (queue.length > 0) {
      const index = queue.pop()!;
      area.push(index);
      const x = index % size;
      if (x > 0) visit(index - 1);
      if (x < size - 1) visit(index + 1);
      if (index >= size) visit(index - size);
      if (index < board.length - size) visit(index + size);
    }
    areas.push(area);
    function visit(next: number) {
      if (!seen[next] && !reached[next] && board[next] !== wall) {
        seen[next] = 1;
        queue.push(next);
      }
    }
  }
  return areas;
}

function flood(stack: number[], reached: Uint8Array, size: number, passable: (index: number) => boolean) {
  const total = size * size;
  while (stack.length > 0) {
    const index = stack.pop()!;
    const x = index % size;
    const step = (next: number) => {
      if (!reached[next] && passable(next)) {
        reached[next] = 1;
        stack.push(next);
      }
    };
    if (x > 0) step(index - 1);
    if (x < size - 1) step(index + 1);
    if (index >= size) step(index - size);
    if (index < total - size) step(index + size);
  }
}

// Moore-neighbour tracing (clockwise, y down), starting west of the first
// point in reading order.
const AROUND: Array<[number, number]> = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];

function directionOf(dx: number, dy: number) {
  return AROUND.findIndex(([x, y]) => x === dx && y === dy);
}

// The ring of `seat`'s wall dots around an area, as an ordered polygon. The
// ring is every wall dot next to the area horizontally or vertically, so a
// square ring's corners are cut, as on paper.
export function traceOutline(board: Uint8Array, size: number, area: number[], seat: Seat): Array<[number, number]> {
  const inArea = new Set(area);
  const wall = DOT[seat];
  const shape = new Set<number>(area);
  for (const index of area) {
    const x = index % size;
    const neighbours = [x > 0 ? index - 1 : -1, x < size - 1 ? index + 1 : -1, index - size, index + size];
    for (const next of neighbours) {
      if (next >= 0 && next < board.length && !inArea.has(next) && board[next] === wall) shape.add(next);
    }
  }
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && shape.has(y * size + x);
  let start = Infinity;
  for (const index of shape) if (index < start) start = index;
  const sx = start % size;
  const sy = Math.floor(start / size);
  const outline: Array<[number, number]> = [[sx, sy]];
  // `from` is the direction, seen from the current point, of the last
  // neighbour found outside the shape; the search goes clockwise from it.
  // The first point's west neighbour is outside (it is first in reading order).
  const step = (x: number, y: number, from: number) => {
    for (let k = 1; k <= 8; k += 1) {
      const dir = (from + k) % 8;
      const [dx, dy] = AROUND[dir];
      if (has(x + dx, y + dy)) {
        // The neighbour checked just before `dir` was outside; its direction
        // seen from the new point.
        const [bx, by] = AROUND[(dir + 7) % 8];
        const back = directionOf(x + bx - (x + dx), y + by - (y + dy));
        return { x: x + dx, y: y + dy, from: back };
      }
    }
    return null;
  };
  let current = step(sx, sy, 6);
  if (!current) return outline; // a single point
  const second = current;
  const limit = shape.size * 8 + 16;
  for (let steps = 0; steps < limit; steps += 1) {
    if (current.x === sx && current.y === sy) {
      // Back at the start: done once the walk would repeat (Jacob's rule).
      const next = step(current.x, current.y, current.from);
      if (!next || (next.x === second.x && next.y === second.y)) break;
    } else {
      outline.push([current.x, current.y]);
    }
    const next = step(current.x, current.y, current.from);
    if (!next) break;
    current = next;
  }
  // The area's own points are never on the ring: the trace only walks them
  // when a wall dot is missing, which an enclosed area does not allow.
  return outline.filter(([x, y]) => !inArea.has(y * size + x));
}

function capture(board: Uint8Array, size: number, area: number[], by: Seat, move: number): CaptureEvent {
  const victim = other(by);
  const dots: number[] = [];
  for (const index of area) {
    const cell = board[index];
    if (cell === DOT[victim]) {
      board[index] = CAPTURED[victim];
      dots.push(index);
    } else if (cell === EMPTY || cell === TERRITORY[victim] || cell === TERRITORY[by]) {
      board[index] = TERRITORY[by];
    }
    // Captured dots stay as they are: never freed, scored once.
  }
  return { by, move, outline: traceOutline(board, size, area, by), dots, area: area.length };
}

function hasActive(board: Uint8Array, area: number[], seat: Seat) {
  const dot = DOT[seat];
  return area.some((index) => board[index] === dot);
}

function scoresOf(board: Uint8Array): [number, number] {
  let zero = 0;
  let one = 0;
  for (let i = 0; i < board.length; i += 1) {
    if (board[i] === CAPTURED[1]) zero += 1;
    else if (board[i] === CAPTURED[0]) one += 1;
  }
  return [zero, one];
}

function winnerByScore(scores: [number, number]): Seat | null {
  if (scores[0] === scores[1]) return null;
  return scores[0] > scores[1] ? 0 : 1;
}

// Applies one move by `seat`. Throws PunktidRuleError for an illegal move;
// never changes the position it was given.
export function applyMove(position: PunktidPosition, seat: Seat, move: PunktidMove, rules: GameRules): MoveOutcome {
  if (position.result) throw new PunktidRuleError('game_over', 'Mäng on läbi.');
  if (move.kind === 'surrender') {
    // Either player may surrender at any time, not only on their turn.
    return {
      position: { ...position, moveCount: position.moveCount + 1, result: { winner: other(seat), reason: 'surrender' } },
      captures: [],
      captured: 0
    };
  }
  if (seat !== position.turn) throw new PunktidRuleError('not_your_turn', 'Praegu on vastase kord.');
  if (move.kind === 'pass') {
    const passesInRow = position.passesInRow + 1;
    const next: PunktidPosition = { ...position, turn: other(seat), moveCount: position.moveCount + 1, passesInRow };
    if (passesInRow >= 2) next.result = { winner: winnerByScore(position.scores), reason: 'passes' };
    return { position: next, captures: [], captured: 0 };
  }
  if (move.kind !== 'dot') throw new PunktidRuleError('invalid_move', 'Tundmatu käik.');
  const { size } = position;
  if (!onBoard(size, move.x, move.y)) throw new PunktidRuleError('off_board', 'See punkt on laualt väljas.');
  const index = move.y * size + move.x;
  const board = decode(position.cells);
  if (board[index] === TERRITORY[0] || board[index] === TERRITORY[1]) throw new PunktidRuleError('territory', 'Sellesse punkti ei saa enam panna: see on püütud ala sees.');
  if (board[index] !== EMPTY) throw new PunktidRuleError('occupied', 'Selles punktis on juba täpp.');

  const moveNo = position.moveCount + 1;
  board[index] = DOT[seat];
  const events: CaptureEvent[] = [];
  for (const area of enclosedAreas(board, size, seat)) {
    if (hasActive(board, area, other(seat))) events.push(capture(board, size, area, seat, moveNo));
  }
  if (events.length === 0) {
    // The trap rule: a dot put into the opponent's enclosure is captured at once.
    const opponent = other(seat);
    const trap = enclosedAreas(board, size, opponent).find((area) => area.includes(index));
    if (trap && hasActive(board, trap, seat)) events.push(capture(board, size, trap, opponent, moveNo));
  }

  const scores = scoresOf(board);
  const next: PunktidPosition = {
    size,
    cells: encode(board),
    turn: other(seat),
    moveCount: moveNo,
    passesInRow: 0,
    scores,
    captures: [...position.captures, ...events],
    lastDot: { x: move.x, y: move.y, seat },
    result: null
  };
  if (rules.target !== null && (scores[0] >= rules.target || scores[1] >= rules.target)) {
    next.result = { winner: winnerByScore(scores), reason: 'target' };
  } else if (!next.cells.includes('.')) {
    next.result = { winner: winnerByScore(scores), reason: 'full' };
  }
  const captured = events.reduce((sum, event) => sum + event.dots.length, 0);
  return { position: next, captures: events, captured };
}

export type RecordedMove = { seat: Seat; move: PunktidMove };

// Replays a move list from an empty board: the stored position is only a
// cache of this.
export function replay(moves: RecordedMove[], rules: GameRules): PunktidPosition {
  let position = newPosition(rules.size);
  for (const { seat, move } of moves) position = applyMove(position, seat, move, rules).position;
  return position;
}

// Dots each seat has captured, counted on the board (the invariant the
// scores must always equal).
export function capturedOnBoard(position: PunktidPosition): [number, number] {
  let a = 0;
  let b = 0;
  for (const char of position.cells) {
    if (char === 'B') a += 1;
    else if (char === 'A') b += 1;
  }
  return [a, b];
}

export function parseMove(value: unknown): PunktidMove | null {
  if (!value || typeof value !== 'object') return null;
  const body = value as Record<string, unknown>;
  if (body.kind === 'pass') return { kind: 'pass' };
  if (body.kind === 'surrender') return { kind: 'surrender' };
  if (body.kind === 'dot' && typeof body.x === 'number' && typeof body.y === 'number' && Number.isInteger(body.x) && Number.isInteger(body.y)) {
    return { kind: 'dot', x: body.x, y: body.y };
  }
  return null;
}
