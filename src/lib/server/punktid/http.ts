import { NextRequest, NextResponse } from 'next/server';
import { actionIdFrom, readJsonObject, runJsonRoute, serverErrorResponse } from '@/lib/server/http/responses';
import { requireParentSession } from '@/lib/server/http/parentGuard';
import { ACTION_ID_PATTERN } from '@/lib/textbook/api';
import { GAME_ID_PATTERN, isPunktidPlayer, PUNKTID_ERROR_STATUS, type PunktidErrorResponse, type PunktidPlayer } from '@/lib/punktid/api';
import { dashboard, makeMove, PunktidApiError, readGame, setColor, startGame } from '@/lib/server/punktid/games';

// HTTP glue for Punktid. While the game is parent-only (plan step 3) every
// route is under /api/parent/punktid and needs a parent session; the parent
// area may sit in any of the four seats, named by ?seat=, so KO can play a
// whole game alone. The middleware already enforces the parent session and
// CSRF for /api/parent/* writes. When the game opens to the children (plan
// step 5), child routes will check the device binding for kiur/kirsi with
// deviceDecision, as Kaardimäng does.

async function seatOf(req: NextRequest): Promise<PunktidPlayer> {
  await requireParentSession();
  const seat = new URL(req.url).searchParams.get('seat');
  if (!isPunktidPlayer(seat)) throw new PunktidApiError('invalid_request', 'Vali, kelle kohal sa mängid.');
  return seat;
}

function errorResponse(error: unknown) {
  if (error instanceof PunktidApiError) {
    const body: PunktidErrorResponse = { code: error.code, message: error.message, ...(error.game ? { game: error.game } : {}) };
    return NextResponse.json(body, { status: PUNKTID_ERROR_STATUS[error.code] });
  }
  return serverErrorResponse('Punktid', error);
}

const run = (work: () => Promise<unknown> | unknown) => runJsonRoute(work, errorResponse);
const invalid = (message: string) => new PunktidApiError('invalid_request', message);
const readJson = (req: NextRequest) => readJsonObject(req, invalid);
const actionIdOf = (body: Record<string, unknown>) => actionIdFrom(body, ACTION_ID_PATTERN, invalid);

function gameIdOf(value: string | undefined): string {
  if (typeof value !== 'string' || !GAME_ID_PATTERN.test(value)) throw new PunktidApiError('not_found', 'Mängu ei leitud.');
  return value;
}

function sinceOf(req: NextRequest): number | undefined {
  const raw = new URL(req.url).searchParams.get('since');
  if (raw === null) return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

type GameParams = { params: Promise<{ gameId: string }> };

export const punktidHandlers = {
  // GET ?seat=: running games, who can be challenged, scoreboard, colours.
  dashboard: {
    GET: (req: NextRequest) => run(async () => dashboard(await seatOf(req)))
  },
  // POST ?seat= { opponent, mode: 'endless' | 'target', target?, actionId }
  start: {
    POST: (req: NextRequest) => run(async () => {
      const seat = await seatOf(req);
      const body = await readJson(req);
      return { game: startGame(seat, { opponent: body.opponent, mode: body.mode, target: body.target, actionId: actionIdOf(body) }) };
    })
  },
  // GET ?seat=&since=: the game, or { unchanged } when `since` is current.
  game: {
    GET: (req: NextRequest, { params }: GameParams) => run(async () => {
      const seat = await seatOf(req);
      const { gameId } = await params;
      return readGame(seat, gameIdOf(gameId), sinceOf(req));
    })
  },
  // POST ?seat= { move: { kind: 'dot', x, y } | { kind: 'pass' } | { kind: 'surrender' }, moveCount, actionId }
  move: {
    POST: (req: NextRequest, { params }: GameParams) => run(async () => {
      const seat = await seatOf(req);
      const { gameId } = await params;
      const id = gameIdOf(gameId);
      const body = await readJson(req);
      return { game: makeMove(seat, id, { move: body.move, moveCount: body.moveCount, actionId: actionIdOf(body) }) };
    })
  },
  // POST ?seat= { color }
  color: {
    POST: (req: NextRequest) => run(async () => {
      const seat = await seatOf(req);
      const body = await readJson(req);
      setColor(seat, body.color);
      return dashboard(seat);
    })
  }
};
