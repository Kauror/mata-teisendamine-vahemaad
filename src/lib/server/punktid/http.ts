import { NextRequest, NextResponse } from 'next/server';
import { actionIdFrom, readJsonObject, runJsonRoute, serverErrorResponse } from '@/lib/server/http/responses';
import { deviceDecision } from '@/lib/server/deviceAccess';
import { requireParentSession } from '@/lib/server/http/parentGuard';
import { ACTION_ID_PATTERN } from '@/lib/textbook/api';
import { GAME_ID_PATTERN, isChildPunktidPlayer, isPunktidPlayer, PUNKTID_ERROR_STATUS, type PunktidErrorResponse, type ChildWaitingResponse, type ParentWaitingResponse, type PunktidPlayer, type PunktidScope } from '@/lib/punktid/api';
import { dashboard, makeMove, PunktidApiError, readGame, setColor, startGame, waitingCounts } from '@/lib/server/punktid/games';

// HTTP glue for Punktid, in two scopes with the same handlers:
// - parent: /api/parent/punktid…, a parent session; the parent area may sit in
//   any of the four seats, named by ?seat=, so KO can play a whole game alone.
//   The middleware enforces the parent session and CSRF for writes.
// - child: /api/punktid…, the family session; ?seat= is kiur or kirsi, and a
//   write is refused when the device is bound to the other child (as in
//   Kaardimäng). The middleware refuses child writes while a parent peeks.

async function seatOf(req: NextRequest, scope: PunktidScope, write: boolean): Promise<PunktidPlayer> {
  const seat = new URL(req.url).searchParams.get('seat');
  if (scope === 'parent') {
    await requireParentSession();
    if (!isPunktidPlayer(seat)) throw new PunktidApiError('invalid_request', 'Vali, kelle kohal sa mängid.');
    return seat;
  }
  if (!isChildPunktidPlayer(seat)) throw new PunktidApiError('invalid_request', 'Vali, kes mängib.');
  if (write) {
    const decision = await deviceDecision(req, seat);
    if (!decision.ok) throw new PunktidApiError('forbidden', decision.message);
  }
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

function handlersFor(scope: PunktidScope) {
  const reader = (req: NextRequest) => seatOf(req, scope, false);
  const writer = (req: NextRequest) => seatOf(req, scope, true);
  return {
    // GET ?seat=: running games, who can be challenged, scoreboard, colours.
    dashboard: {
      GET: (req: NextRequest) => run(async () => dashboard(await reader(req)))
    },
    // POST ?seat= { opponent, mode: 'endless' | 'target', target?, actionId }
    start: {
      POST: (req: NextRequest) => run(async () => {
        const seat = await writer(req);
        const body = await readJson(req);
        return { game: startGame(seat, { opponent: body.opponent, mode: body.mode, target: body.target, actionId: actionIdOf(body) }) };
      })
    },
    // GET ?seat=&since=: the game, or { unchanged } when `since` is current.
    game: {
      GET: (req: NextRequest, { params }: GameParams) => run(async () => {
        const seat = await reader(req);
        const { gameId } = await params;
        return readGame(seat, gameIdOf(gameId), sinceOf(req));
      })
    },
    // POST ?seat= { move: { kind: 'dot', x, y } | { kind: 'pass' } | { kind: 'surrender' }, moveCount, actionId }
    move: {
      POST: (req: NextRequest, { params }: GameParams) => run(async () => {
        const seat = await writer(req);
        const { gameId } = await params;
        const id = gameIdOf(gameId);
        const body = await readJson(req);
        return { game: makeMove(seat, id, { move: body.move, moveCount: body.moveCount, actionId: actionIdOf(body) }) };
      })
    },
    // POST ?seat= { color }
    color: {
      POST: (req: NextRequest) => run(async () => {
        const seat = await writer(req);
        const body = await readJson(req);
        setColor(seat, body.color);
        return dashboard(seat);
      })
    }
  };
}

export const punktidHandlers = handlersFor('parent');
export const childPunktidHandlers = handlersFor('child');

// The red dots. GET /api/punktid/waiting?seat=kiur: that child's own count.
// GET /api/parent/punktid/waiting: everyone's, for the Kaur and Kairi buttons.
export const punktidWaitingHandlers = {
  child: {
    GET: (req: NextRequest) => run(async (): Promise<ChildWaitingResponse> => {
      const seat = await seatOf(req, 'child', false);
      return { count: waitingCounts()[seat] };
    })
  },
  parent: {
    GET: () => run(async (): Promise<ParentWaitingResponse> => {
      await requireParentSession();
      return { counts: waitingCounts() };
    })
  }
};
