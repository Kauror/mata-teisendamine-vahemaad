import { randomUUID } from 'node:crypto';
import db from '@/lib/db';
import {
  applyMove,
  newPosition,
  parseMove,
  PUNKTID_SIZE,
  PunktidRuleError,
  replay,
  type EndReason,
  type PunktidMove,
  type PunktidPosition,
  type RecordedMove,
  type Seat
} from '@/lib/punktid/engine';
import {
  boardColors,
  DEFAULT_COLORS,
  isPunktidColor,
  isPunktidPlayer,
  pairKeyOf,
  PUNKTID_PLAYERS,
  TARGET_MAX,
  TARGET_MIN,
  type DashboardResponse,
  type GameResponse,
  type GameSummary,
  type GameView,
  type PairScore,
  type PunktidColor,
  type PunktidErrorCode,
  type PunktidMode,
  type PunktidPlayer,
  type ScoreLine
} from '@/lib/punktid/api';

// Punktid on the server: the referee. A phone only sends "a dot here", "pass"
// or "surrender"; everything else — whose turn, legality, captures, the end —
// is decided here with lib/punktid/engine.ts, inside one immediate
// transaction per move. punktid_moves is the truth; the game row's
// positionJson is a cache rebuilt from it when it is missing or broken.
//
// Who may act for which player is the route's business (http.ts); every
// function here takes the player it acts for as already checked.

export class PunktidApiError extends Error {
  constructor(readonly code: PunktidErrorCode, message: string, readonly game?: GameView) {
    super(message);
  }
}

type GameRow = {
  id: string;
  kind: 'family' | 'local';
  player0: PunktidPlayer;
  player1: PunktidPlayer;
  challenger: PunktidPlayer | null;
  pairKey: string | null;
  size: number;
  mode: PunktidMode;
  target: number | null;
  status: 'running' | 'finished';
  turn: Seat;
  moveCount: number;
  score0: number;
  score1: number;
  passesInRow: number;
  positionJson: string;
  winnerSeat: Seat | null;
  endReason: EndReason | null;
  startActionId: string;
  startedAt: string;
  lastMoveAt: string | null;
  finishedAt: string | null;
};

type StoredPosition = Pick<PunktidPosition, 'cells' | 'captures' | 'lastDot'>;

const now = () => new Date().toISOString();

function seatOf(row: GameRow, player: PunktidPlayer): Seat | null {
  if (row.player0 === player) return 0;
  if (row.player1 === player) return 1;
  return null;
}

function readRow(gameId: string): GameRow {
  const row = db.prepare("SELECT * FROM punktid_games WHERE id = ? AND kind = 'family'").get(gameId) as GameRow | undefined;
  if (!row) throw new PunktidApiError('not_found', 'Mängu ei leitud.');
  return row;
}

function movesOf(gameId: string): RecordedMove[] {
  const rows = db.prepare('SELECT seat, kind, x, y FROM punktid_moves WHERE gameId = ? ORDER BY moveNo').all(gameId) as Array<{ seat: Seat; kind: PunktidMove['kind']; x: number | null; y: number | null }>;
  return rows.map((row) => ({ seat: row.seat, move: row.kind === 'dot' ? { kind: 'dot', x: row.x!, y: row.y! } : { kind: row.kind } as PunktidMove }));
}

// The game's full position: the stored cache, or a replay of its moves when
// the cache is missing or does not match the row.
export function positionOf(row: GameRow): PunktidPosition {
  try {
    const stored = JSON.parse(row.positionJson) as StoredPosition;
    if (typeof stored.cells === 'string' && stored.cells.length === row.size * row.size && Array.isArray(stored.captures)) {
      return {
        size: row.size,
        cells: stored.cells,
        captures: stored.captures,
        lastDot: stored.lastDot ?? null,
        turn: row.turn,
        moveCount: row.moveCount,
        passesInRow: row.passesInRow,
        scores: [row.score0, row.score1],
        result: row.endReason ? { winner: row.winnerSeat, reason: row.endReason } : null
      };
    }
  } catch {
    // Fall through to the replay.
  }
  return replay(movesOf(row.id), { size: row.size, target: row.target });
}

function storedOf(position: PunktidPosition): string {
  const stored: StoredPosition = { cells: position.cells, captures: position.captures, lastDot: position.lastDot };
  return JSON.stringify(stored);
}

// ---- colours ---------------------------------------------------------------

export function playerColors(): Record<PunktidPlayer, PunktidColor> {
  const colors = { ...DEFAULT_COLORS };
  const rows = db.prepare('SELECT player, color FROM punktid_players').all() as Array<{ player: string; color: string }>;
  for (const row of rows) if (isPunktidPlayer(row.player) && isPunktidColor(row.color)) colors[row.player] = row.color;
  return colors;
}

export function setColor(player: PunktidPlayer, color: unknown) {
  if (!isPunktidColor(color)) throw new PunktidApiError('invalid_request', 'Vali värv.');
  db.prepare(`
    INSERT INTO punktid_players (player, color, updatedAt) VALUES (?, ?, ?)
    ON CONFLICT(player) DO UPDATE SET color = excluded.color, updatedAt = excluded.updatedAt
  `).run(player, color, now());
}

// ---- reading ---------------------------------------------------------------

function summaryOf(row: GameRow, viewer: PunktidPlayer): GameSummary {
  const mySeat = seatOf(row, viewer);
  return {
    id: row.id,
    players: [row.player0, row.player1],
    mySeat,
    opponent: mySeat === null ? null : mySeat === 0 ? row.player1 : row.player0,
    mode: row.mode,
    target: row.target,
    status: row.status,
    turn: row.turn,
    myTurn: row.status === 'running' && mySeat === row.turn,
    moveCount: row.moveCount,
    scores: [row.score0, row.score1],
    startedAt: row.startedAt,
    lastMoveAt: row.lastMoveAt,
    finishedAt: row.finishedAt,
    winnerSeat: row.winnerSeat,
    endReason: row.endReason
  };
}

function viewOf(row: GameRow, viewer: PunktidPlayer, colors = playerColors()): GameView {
  const position = positionOf(row);
  const summary = summaryOf(row, viewer);
  return {
    ...summary,
    size: row.size,
    cells: position.cells,
    captures: position.captures,
    lastDot: position.lastDot,
    colors: boardColors([colors[row.player0], colors[row.player1]], summary.mySeat)
  };
}

// A game for `viewer`; any family member may look at any family game (the
// board is the family's), but only its two players may move. `since` is the
// move counter the page already shows: when nothing changed, the answer is
// a tiny "nothing new".
export function readGame(viewer: PunktidPlayer, gameId: string, since?: number): GameResponse {
  const row = readRow(gameId);
  if (since !== undefined && since === row.moveCount) return { unchanged: true, moveCount: row.moveCount };
  return { game: viewOf(row, viewer) };
}

function emptyLine(): ScoreLine {
  return { played: 0, wins: 0, losses: 0, draws: 0, captured: 0, biggestWin: null };
}

function addResult(line: ScoreLine, mine: number, theirs: number, winner: boolean | null) {
  line.played += 1;
  line.captured += mine;
  if (winner === null) line.draws += 1;
  else if (winner) {
    line.wins += 1;
    const margin = mine - theirs;
    if (line.biggestWin === null || margin > line.biggestWin) line.biggestWin = margin;
  } else line.losses += 1;
}

export function dashboard(seat: PunktidPlayer): DashboardResponse {
  const rows = db.prepare("SELECT * FROM punktid_games WHERE kind = 'family' ORDER BY COALESCE(finishedAt, lastMoveAt, startedAt) DESC").all() as GameRow[];
  const running = rows.filter((row) => row.status === 'running' && seatOf(row, seat) !== null).map((row) => summaryOf(row, seat));
  // Waiting for your move first, then the most recently moved.
  running.sort((a, b) => Number(b.myTurn) - Number(a.myTurn) || (b.lastMoveAt ?? b.startedAt).localeCompare(a.lastMoveAt ?? a.startedAt));
  const busy = new Set(running.map((game) => game.opponent));
  const challengeable = PUNKTID_PLAYERS.filter((player) => player !== seat && !busy.has(player));

  const finishedRows = rows.filter((row) => row.status === 'finished');
  const players = new Map<PunktidPlayer, ScoreLine>(PUNKTID_PLAYERS.map((player) => [player, emptyLine()]));
  const pairs = new Map<string, PairScore>();
  for (const row of finishedRows) {
    const key = pairKeyOf(row.player0, row.player1);
    const [first, second] = key.split(':') as [PunktidPlayer, PunktidPlayer];
    let pair = pairs.get(key);
    if (!pair) {
      pair = { pair: [first, second], lines: [emptyLine(), emptyLine()] };
      pairs.set(key, pair);
    }
    const scores = [row.score0, row.score1];
    for (const seatIndex of [0, 1] as const) {
      const player = seatIndex === 0 ? row.player0 : row.player1;
      const won = row.winnerSeat === null ? null : row.winnerSeat === seatIndex;
      addResult(players.get(player)!, scores[seatIndex], scores[1 - seatIndex], won);
      addResult(pair.lines[player === first ? 0 : 1], scores[seatIndex], scores[1 - seatIndex], won);
    }
  }
  return {
    seat,
    colors: playerColors(),
    running,
    challengeable,
    scoreboard: {
      players: PUNKTID_PLAYERS.map((player) => ({ player, line: players.get(player)! })),
      pairs: [...pairs.values()]
    },
    finished: finishedRows.map((row) => summaryOf(row, seat))
  };
}

// The red dot on the Punktid buttons: for each player, how many running games
// wait for their move. A new challenge counts too, since the challenged
// player moves first.
export function waitingCounts(): Record<PunktidPlayer, number> {
  const counts = Object.fromEntries(PUNKTID_PLAYERS.map((player) => [player, 0])) as Record<PunktidPlayer, number>;
  const rows = db.prepare(`
    SELECT CASE turn WHEN 0 THEN player0 ELSE player1 END AS player, COUNT(*) AS waiting
    FROM punktid_games
    WHERE kind = 'family' AND status = 'running'
    GROUP BY player
  `).all() as Array<{ player: string; waiting: number }>;
  for (const row of rows) if (isPunktidPlayer(row.player)) counts[row.player] = row.waiting;
  return counts;
}

// ---- starting --------------------------------------------------------------

export type StartInput = { opponent: unknown; mode: unknown; target: unknown; actionId: string };

function isUniqueViolation(error: unknown) {
  return error instanceof Error && (error as { code?: string }).code?.startsWith('SQLITE_CONSTRAINT') === true;
}

// The challenger starts a game at once; the challenged player moves first.
export function startGame(challenger: PunktidPlayer, input: StartInput): GameView {
  const { opponent, mode } = input;
  if (!isPunktidPlayer(opponent) || opponent === challenger) throw new PunktidApiError('invalid_request', 'Vali, kellega mängida.');
  if (mode !== 'endless' && mode !== 'target') throw new PunktidApiError('invalid_request', 'Vali mänguviis.');
  let target: number | null = null;
  if (mode === 'target') {
    const value = typeof input.target === 'string' ? Number(input.target) : input.target;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < TARGET_MIN || value > TARGET_MAX) {
      throw new PunktidApiError('invalid_request', `Eesmärk peab olema täisarv ${TARGET_MIN}–${TARGET_MAX}.`);
    }
    target = value;
  }
  return db.transaction(() => {
    const again = db.prepare('SELECT * FROM punktid_games WHERE startActionId = ?').get(input.actionId) as GameRow | undefined;
    if (again) {
      if (again.challenger !== challenger) throw new PunktidApiError('invalid_request', 'Tegevuse tunnus on juba kasutusel.');
      return viewOf(again, challenger);
    }
    const id = `pk_${randomUUID()}`;
    const startedAt = now();
    const position = newPosition(PUNKTID_SIZE);
    try {
      db.prepare(`
        INSERT INTO punktid_games (
          id, kind, player0, player1, challenger, pairKey, size, mode, target, status, turn,
          moveCount, score0, score1, passesInRow, positionJson, startActionId, startedAt
        ) VALUES (?, 'family', ?, ?, ?, ?, ?, ?, ?, 'running', 0, 0, 0, 0, 0, ?, ?, ?)
      `).run(id, opponent, challenger, challenger, pairKeyOf(challenger, opponent), PUNKTID_SIZE, mode, target, storedOf(position), input.actionId, startedAt);
    } catch (error) {
      if (isUniqueViolation(error)) throw new PunktidApiError('pair_busy', 'Teil on juba üks pooleli mäng. Lõpetage see enne uut.');
      throw error;
    }
    return viewOf(readRow(id), challenger);
  }).immediate();
}

// ---- moving ----------------------------------------------------------------

export type MoveInput = { move: unknown; moveCount: unknown; actionId: string };

export function makeMove(player: PunktidPlayer, gameId: string, input: MoveInput): GameView {
  const move = parseMove(input.move);
  if (!move) throw new PunktidApiError('invalid_request', 'Käik on vigane.');
  return db.transaction(() => {
    const row = readRow(gameId);
    const seat = seatOf(row, player);
    if (seat === null) throw new PunktidApiError('forbidden', 'Sa ei mängi selles mängus.');
    // A resent move (lost answer): applied once, answered with the game now.
    const done = db.prepare('SELECT seat FROM punktid_moves WHERE gameId = ? AND actionId = ?').get(gameId, input.actionId) as { seat: Seat } | undefined;
    if (done) {
      if (done.seat !== seat) throw new PunktidApiError('invalid_request', 'Tegevuse tunnus on juba kasutusel.');
      return viewOf(row, player);
    }
    if (input.moveCount !== row.moveCount) throw new PunktidApiError('stale', 'Laual on vahepeal midagi muutunud.', viewOf(row, player));
    const position = positionOf(row);
    let outcome;
    try {
      outcome = applyMove(position, seat, move, { size: row.size, target: row.target });
    } catch (error) {
      if (error instanceof PunktidRuleError) throw new PunktidApiError('rule', error.message, viewOf(row, player));
      throw error;
    }
    const next = outcome.position;
    const at = now();
    db.prepare(`
      INSERT INTO punktid_moves (gameId, moveNo, seat, player, kind, x, y, captured, actionId, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(gameId, next.moveCount, seat, player, move.kind, move.kind === 'dot' ? move.x : null, move.kind === 'dot' ? move.y : null, outcome.captured, input.actionId, at);
    const finished = next.result !== null;
    db.prepare(`
      UPDATE punktid_games SET
        turn = ?, moveCount = ?, score0 = ?, score1 = ?, passesInRow = ?, positionJson = ?,
        status = ?, winnerSeat = ?, endReason = ?, lastMoveAt = ?, finishedAt = ?,
        reminderMoveCount = NULL, remindersSent = 0
      WHERE id = ? AND moveCount = ?
    `).run(
      next.turn, next.moveCount, next.scores[0], next.scores[1], next.passesInRow, storedOf(next),
      finished ? 'finished' : 'running', next.result?.winner ?? null, next.result?.reason ?? null, at, finished ? at : null,
      gameId, row.moveCount
    );
    return viewOf(readRow(gameId), player);
  }).immediate();
}

// Rebuilds the position cache of a game from its moves (support tool; the
// read path already falls back to a replay when the cache is broken).
export function rebuildPosition(gameId: string) {
  const row = readRow(gameId);
  const position = replay(movesOf(gameId), { size: row.size, target: row.target });
  db.prepare('UPDATE punktid_games SET positionJson = ? WHERE id = ?').run(storedOf(position), gameId);
  return position;
}
