import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import db from '@/lib/db';
import { replay, type RecordedMove } from '@/lib/punktid/engine';
import type { GameView } from '@/lib/punktid/api';
import { dashboard, makeMove, positionOf, PunktidApiError, readGame, setColor, startGame, waitingCounts } from '@/lib/server/punktid/games';
import { childPunktidHandlers, punktidHandlers, punktidWaitingHandlers } from '@/lib/server/punktid/http';

vi.mock('@/lib/parentAuth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/parentAuth')>()),
  hasParentSession: async () => true
}));

// Which child the device is bound to in the child-route tests (null: any).
let boundTo: 'kiur' | 'kirsi' | null = null;
vi.mock('@/lib/server/deviceAccess', () => ({
  deviceDecision: async (_req: unknown, learner: string) => (
    boundTo === null || boundTo === learner ? { ok: true } : { ok: false, code: 'device_bound', message: 'See seade on teise lapse oma.' }
  )
}));

let counter = 0;
const aid = () => `punktid-${++counter}-xx`;

function code(work: () => unknown) {
  try {
    work();
  } catch (error) {
    expect(error).toBeInstanceOf(PunktidApiError);
    return (error as PunktidApiError).code;
  }
  throw new Error('expected an error');
}

function dotAt(game: GameView, player: 'kiur' | 'kirsi' | 'kaur' | 'kairi', x: number, y: number) {
  return makeMove(player, game.id, { move: { kind: 'dot', x, y }, moveCount: game.moveCount, actionId: aid() });
}

beforeEach(() => {
  boundTo = null;
  db.exec('DELETE FROM punktid_moves; DELETE FROM punktid_games; DELETE FROM punktid_players;');
});

describe('Punktid server', () => {
  it('starts a game at once with the challenged player moving first', () => {
    const game = startGame('kaur', { opponent: 'kiur', mode: 'endless', target: null, actionId: aid() });
    expect(game.players).toEqual(['kiur', 'kaur']);
    expect(game.turn).toBe(0);
    expect(game.mySeat).toBe(1);
    expect(game.myTurn).toBe(false);
    expect(game.size).toBe(45);
    expect(game.cells).toBe('.'.repeat(45 * 45));
    expect(game.colors).toEqual(['blue', 'green']);
  });

  it('allows one running game per pair, whoever challenges', () => {
    startGame('kaur', { opponent: 'kiur', mode: 'endless', target: null, actionId: aid() });
    expect(code(() => startGame('kiur', { opponent: 'kaur', mode: 'endless', target: null, actionId: aid() }))).toBe('pair_busy');
    // Other pairs are free.
    startGame('kaur', { opponent: 'kirsi', mode: 'target', target: 10, actionId: aid() });
    startGame('kiur', { opponent: 'kirsi', mode: 'endless', target: null, actionId: aid() });
    expect(dashboard('kaur').challengeable).toEqual(['kairi']);
  });

  it('the database itself refuses a second running game for a pair', () => {
    startGame('kaur', { opponent: 'kiur', mode: 'endless', target: null, actionId: aid() });
    const insert = () => db.prepare(`
      INSERT INTO punktid_games (id, kind, player0, player1, challenger, pairKey, size, mode, status, turn, positionJson, startActionId, startedAt)
      VALUES ('pk_x', 'family', 'kaur', 'kiur', 'kiur', 'kaur:kiur', 45, 'endless', 'running', 0, '{}', 'manual-x', '2026-12-19')
    `).run();
    expect(insert).toThrow(/UNIQUE/);
  });

  it('replays a start with the same action id instead of starting twice', () => {
    const actionId = aid();
    const first = startGame('kaur', { opponent: 'kiur', mode: 'endless', target: null, actionId });
    const again = startGame('kaur', { opponent: 'kiur', mode: 'endless', target: null, actionId });
    expect(again.id).toBe(first.id);
  });

  it('validates the opponent and the target', () => {
    expect(code(() => startGame('kaur', { opponent: 'kaur', mode: 'endless', target: null, actionId: aid() }))).toBe('invalid_request');
    expect(code(() => startGame('kaur', { opponent: 'mari', mode: 'endless', target: null, actionId: aid() }))).toBe('invalid_request');
    expect(code(() => startGame('kaur', { opponent: 'kiur', mode: 'target', target: 0, actionId: aid() }))).toBe('invalid_request');
    expect(code(() => startGame('kaur', { opponent: 'kiur', mode: 'target', target: 2.5, actionId: aid() }))).toBe('invalid_request');
    expect(startGame('kaur', { opponent: 'kiur', mode: 'target', target: '7', actionId: aid() }).target).toBe(7);
  });

  it('plays a game between two simulated players: turns, seats, stale counters and resent moves', () => {
    let game = startGame('kaur', { opponent: 'kiur', mode: 'target', target: 1, actionId: aid() });
    // Not your turn, not your game.
    expect(code(() => dotAt(game, 'kaur', 5, 5))).toBe('rule');
    expect(code(() => dotAt(game, 'kirsi', 5, 5))).toBe('forbidden');

    // Kiur (seat 0) builds a diamond round Kaur's dot at (10,10).
    const kiur: Array<[number, number]> = [[10, 9], [9, 10], [10, 11], [11, 10]];
    const kaur: Array<[number, number]> = [[10, 10], [30, 30], [31, 31]];
    for (let i = 0; i < kiur.length; i += 1) {
      game = dotAt(game, 'kiur', ...kiur[i]);
      if (i < kaur.length && !game.endReason) game = dotAt(game, 'kaur', ...kaur[i]);
    }
    expect(game.status).toBe('finished');
    expect(game.endReason).toBe('target');
    expect(game.winnerSeat).toBe(0);
    expect(game.scores).toEqual([1, 0]);
    expect(game.captures).toHaveLength(1);

    // The move log replays to the stored position.
    const moves = db.prepare('SELECT seat, kind, x, y FROM punktid_moves WHERE gameId = ? ORDER BY moveNo').all(game.id) as Array<{ seat: 0 | 1; kind: 'dot'; x: number; y: number }>;
    const recorded: RecordedMove[] = moves.map((row) => ({ seat: row.seat, move: { kind: 'dot', x: row.x, y: row.y } }));
    const replayed = replay(recorded, { size: 45, target: 1 });
    expect(replayed.cells).toBe(game.cells);
    expect(replayed.scores).toEqual(game.scores);
    expect(code(() => dotAt(game, 'kaur', 0, 0))).toBe('rule');
  });

  it('refuses a stale move counter and applies a resent move once', () => {
    const game = startGame('kaur', { opponent: 'kiur', mode: 'endless', target: null, actionId: aid() });
    const actionId = aid();
    const moved = makeMove('kiur', game.id, { move: { kind: 'dot', x: 1, y: 1 }, moveCount: 0, actionId });
    expect(moved.moveCount).toBe(1);
    // The same move again (the answer was lost): no second dot.
    const again = makeMove('kiur', game.id, { move: { kind: 'dot', x: 1, y: 1 }, moveCount: 0, actionId });
    expect(again.moveCount).toBe(1);
    // A different move made against the old counter is stale.
    try {
      makeMove('kaur', game.id, { move: { kind: 'dot', x: 2, y: 2 }, moveCount: 0, actionId: aid() });
      throw new Error('expected stale');
    } catch (error) {
      expect((error as PunktidApiError).code).toBe('stale');
      expect((error as PunktidApiError).game?.moveCount).toBe(1);
    }
  });

  it('ends by two passes and by surrender, and frees the pair', () => {
    let game = startGame('kairi', { opponent: 'kirsi', mode: 'endless', target: null, actionId: aid() });
    game = makeMove('kirsi', game.id, { move: { kind: 'pass' }, moveCount: 0, actionId: aid() });
    game = makeMove('kairi', game.id, { move: { kind: 'pass' }, moveCount: 1, actionId: aid() });
    expect(game.status).toBe('finished');
    expect(game.endReason).toBe('passes');
    expect(game.winnerSeat).toBeNull();

    game = startGame('kirsi', { opponent: 'kairi', mode: 'endless', target: null, actionId: aid() });
    game = dotAt(game, 'kairi', 3, 3);
    // Surrender on the opponent's turn.
    game = makeMove('kairi', game.id, { move: { kind: 'surrender' }, moveCount: 1, actionId: aid() });
    expect(game.endReason).toBe('surrender');
    expect(game.winnerSeat).toBe(1);
  });

  it('reads "nothing new" when the caller is current, and rebuilds a broken cache from the moves', () => {
    let game = startGame('kaur', { opponent: 'kiur', mode: 'endless', target: null, actionId: aid() });
    game = dotAt(game, 'kiur', 4, 4);
    expect(readGame('kaur', game.id, 1)).toEqual({ unchanged: true, moveCount: 1 });
    db.prepare("UPDATE punktid_games SET positionJson = 'broken' WHERE id = ?").run(game.id);
    const read = readGame('kaur', game.id, 0);
    expect('game' in read && read.game.cells).toBe(game.cells);
    const row = db.prepare('SELECT * FROM punktid_games WHERE id = ?').get(game.id) as Parameters<typeof positionOf>[0];
    expect(positionOf(row).lastDot).toEqual({ x: 4, y: 4, seat: 0 });
  });

  it('builds the scoreboard from finished games', () => {
    const play = (challenger: 'kaur' | 'kiur', opponent: 'kaur' | 'kiur' | 'kirsi', surrender: 'kaur' | 'kiur' | 'kirsi') => {
      const game = startGame(challenger, { opponent, mode: 'endless', target: null, actionId: aid() });
      makeMove(surrender, game.id, { move: { kind: 'surrender' }, moveCount: 0, actionId: aid() });
    };
    play('kaur', 'kiur', 'kiur');
    play('kiur', 'kaur', 'kiur');
    play('kaur', 'kirsi', 'kaur');
    const board = dashboard('kaur');
    const line = (player: string) => board.scoreboard.players.find((row) => row.player === player)!.line;
    expect(line('kaur')).toEqual({ played: 3, wins: 2, losses: 1, draws: 0, captured: 0, biggestWin: 0 });
    expect(line('kirsi')).toMatchObject({ played: 1, wins: 1 });
    const pair = board.scoreboard.pairs.find((item) => item.pair.join(':') === 'kaur:kiur')!;
    expect(pair.lines[0]).toMatchObject({ played: 2, wins: 2 });
    expect(pair.lines[1]).toMatchObject({ played: 2, losses: 2 });
    expect(board.finished).toHaveLength(3);
    expect(board.running).toEqual([]);
  });

  it('keeps a colour per player and shows a clash in a contrasting colour', () => {
    setColor('kaur', 'blue');
    expect(code(() => setColor('kaur', '#fff'))).toBe('invalid_request');
    const game = startGame('kaur', { opponent: 'kiur', mode: 'endless', target: null, actionId: aid() });
    // Both blue: Kaur (seat 1) keeps blue and sees Kiur in the contrast.
    expect(game.colors).toEqual(['orange', 'blue']);
    const asKiur = readGame('kiur', game.id);
    expect('game' in asKiur && asKiur.game.colors).toEqual(['blue', 'orange']);
  });
});

describe('Punktid routes', () => {
  const url = (path: string) => `https://example.test/api/parent/punktid${path}`;
  const post = (path: string, body: unknown) => new NextRequest(url(path), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  it('plays through the handlers in any seat, and refuses a missing seat', async () => {
    const started = await punktidHandlers.start.POST(post('/games?seat=kaur', { opponent: 'kirsi', mode: 'endless', actionId: aid() }));
    expect(started.status).toBe(200);
    const { game } = await started.json() as { game: GameView };
    const params = { params: Promise.resolve({ gameId: game.id }) };
    const moved = await punktidHandlers.move.POST(post(`/games/${game.id}/moves?seat=kirsi`, { move: { kind: 'dot', x: 0, y: 0 }, moveCount: 0, actionId: aid() }), params);
    expect(moved.status).toBe(200);
    const wrongTurn = await punktidHandlers.move.POST(post(`/games/${game.id}/moves?seat=kirsi`, { move: { kind: 'dot', x: 1, y: 0 }, moveCount: 1, actionId: aid() }), params);
    expect(wrongTurn.status).toBe(422);
    expect(await wrongTurn.json()).toMatchObject({ code: 'rule' });
    const noSeat = await punktidHandlers.dashboard.GET(new NextRequest(url('')));
    expect(noSeat.status).toBe(400);
    const read = await punktidHandlers.game.GET(new NextRequest(url(`/games/${game.id}?seat=kaur&since=1`)), params);
    expect(await read.json()).toEqual({ unchanged: true, moveCount: 1 });
    const missing = await punktidHandlers.game.GET(new NextRequest(url('/games/nope?seat=kaur')), { params: Promise.resolve({ gameId: 'nope' }) });
    expect(missing.status).toBe(404);
  });
});

describe('Punktid waiting counts', () => {
  it('counts the running games that wait for each player, a new challenge included', () => {
    expect(waitingCounts()).toEqual({ kiur: 0, kirsi: 0, kaur: 0, kairi: 0 });
    const first = startGame('kaur', { opponent: 'kiur', mode: 'endless', target: null, actionId: aid() });
    startGame('kairi', { opponent: 'kiur', mode: 'endless', target: null, actionId: aid() });
    expect(waitingCounts()).toEqual({ kiur: 2, kirsi: 0, kaur: 0, kairi: 0 });
    dotAt(first, 'kiur', 0, 0);
    expect(waitingCounts()).toEqual({ kiur: 1, kirsi: 0, kaur: 1, kairi: 0 });
    const after = readGame('kaur', first.id);
    makeMove('kaur', first.id, { move: { kind: 'surrender' }, moveCount: 'game' in after ? after.game.moveCount : 0, actionId: aid() });
    expect(waitingCounts()).toEqual({ kiur: 1, kirsi: 0, kaur: 0, kairi: 0 });
  });
});

describe('Punktid child routes', () => {
  const url = (path: string) => `https://example.test/api/punktid${path}`;
  const post = (path: string, body: unknown) => new NextRequest(url(path), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  it('lets a child play only in their own seat, and a bound device only as its child', async () => {
    const asParent = await childPunktidHandlers.dashboard.GET(new NextRequest(url('?seat=kaur')));
    expect(asParent.status).toBe(400);

    const started = await childPunktidHandlers.start.POST(post('/games?seat=kiur', { opponent: 'kirsi', mode: 'endless', actionId: aid() }));
    expect(started.status).toBe(200);
    const { game } = await started.json() as { game: GameView };
    expect(game.players).toEqual(['kirsi', 'kiur']);

    boundTo = 'kiur';
    const params = { params: Promise.resolve({ gameId: game.id }) };
    const asOther = await childPunktidHandlers.move.POST(post(`/games/${game.id}/moves?seat=kirsi`, { move: { kind: 'dot', x: 0, y: 0 }, moveCount: 0, actionId: aid() }), params);
    expect(asOther.status).toBe(403);
    // Reading stays open: the family looks at each other's games.
    const read = await childPunktidHandlers.game.GET(new NextRequest(url(`/games/${game.id}?seat=kirsi`)), params);
    expect(read.status).toBe(200);

    boundTo = 'kirsi';
    const moved = await childPunktidHandlers.move.POST(post(`/games/${game.id}/moves?seat=kirsi`, { move: { kind: 'dot', x: 0, y: 0 }, moveCount: 0, actionId: aid() }), params);
    expect(moved.status).toBe(200);
  });

  it('gives a child their own red-dot count and the parent area all four', async () => {
    startGame('kaur', { opponent: 'kirsi', mode: 'endless', target: null, actionId: aid() });
    const child = await punktidWaitingHandlers.child.GET(new NextRequest(url('/waiting?seat=kirsi')));
    expect(await child.json()).toEqual({ count: 1 });
    const parent = await punktidWaitingHandlers.parent.GET();
    expect(await parent.json()).toEqual({ counts: { kiur: 0, kirsi: 1, kaur: 0, kairi: 0 } });
  });
});
