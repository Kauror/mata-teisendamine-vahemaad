import { NextRequest, NextResponse } from 'next/server';
import { deviceDecision } from '@/lib/server/deviceAccess';
import { actionIdFrom, readJsonObject, revisionFrom, runJsonRoute, serverErrorResponse } from '@/lib/server/http/responses';
import { hasParentSession } from '@/lib/parentAuth';
import { todayDateString } from '@/lib/appDate';
import { ACTION_ID_PATTERN } from '@/lib/textbook/api';
import { KAARDIMANG_CHILD_ENABLED, KAARDIMANG_ERROR_STATUS, ROUND_ID_PATTERN, type KaardimangErrorResponse, type KaardimangScope } from '@/lib/kaardimang/api';
import { CHILD_PLAYERS, isPlayer, PARENT_PLAYERS } from '@/lib/kaardimang/competition';
import { cancelCompetition, CompetitionError, competitionHistoryRows, createCompetition, deleteCompetition, endCompetitionNow, extendCompetition, markNoticeSeen, pendingNotices, playerLevels, setPlayerLevel } from '@/lib/server/kaardimang/competition';
import { answer, getOverview, getRound, KaardimangApiError, markShown, parentCompetitionSummary, parentOverview, resetPreview, startRound, type KaardimangContext } from '@/lib/server/kaardimang/rounds';

// HTTP glue for every Kaardimäng route. The ROUTE decides who plays: child
// routes (/api/kaardimang/…?player=kiur|kirsi) act for a child, parent play
// routes (/api/parent/kaardimang/play/…?player=kairi|kaur) need a parent
// session and act for that parent, preview routes
// (/api/parent/kaardimang/preview/…) need a parent session and act for the
// isolated preview learner. The middleware already enforces the family
// session, parent session + CSRF for /api/parent/* writes, and the peek
// read-only rule for child writes (lib/peekMode.ts).

async function contextFor(scope: KaardimangScope, req: NextRequest): Promise<KaardimangContext> {
  if (scope === 'preview') {
    if (!await hasParentSession()) throw new KaardimangApiError('unauthorized', 'Vanema sisselogimine on vajalik.');
    return { scope, learner: 'preview' };
  }
  const player = new URL(req.url).searchParams.get('player');
  if (scope === 'parent') {
    if (!await hasParentSession()) throw new KaardimangApiError('unauthorized', 'Vanema sisselogimine on vajalik.');
    if (!isPlayer(player) || !PARENT_PLAYERS.includes(player)) throw new KaardimangApiError('invalid_request', 'Vali, kes mängib.');
    return { scope, learner: player };
  }
  if (!KAARDIMANG_CHILD_ENABLED) throw new KaardimangApiError('forbidden', 'Kaardimäng on veel testimisel.');
  // Older pages (before Kirsi could play) send no player: they were Kiur's.
  const child = player ?? 'kiur';
  if (!isPlayer(child) || !CHILD_PLAYERS.includes(child)) throw new KaardimangApiError('invalid_request', 'Vali, kes mängib.');
  return { scope, learner: child };
}

// Child writes: a device bound to the other child may not play as this one.
async function writeContextFor(scope: KaardimangScope, req: NextRequest): Promise<KaardimangContext> {
  const context = await contextFor(scope, req);
  if (scope === 'child' && (context.learner === 'kiur' || context.learner === 'kirsi')) {
    const decision = await deviceDecision(req, context.learner);
    if (!decision.ok) throw new KaardimangApiError('forbidden', decision.message);
  }
  return context;
}

function kaardimangErrorResponse(error: unknown) {
  if (error instanceof KaardimangApiError) {
    const body: KaardimangErrorResponse = { code: error.code, message: error.message, ...(error.round ? { round: error.round } : {}) };
    return NextResponse.json(body, { status: KAARDIMANG_ERROR_STATUS[error.code] });
  }
  return serverErrorResponse('Kaardimäng', error);
}

function run(work: () => Promise<unknown> | unknown) {
  return runJsonRoute(work, kaardimangErrorResponse);
}

const invalidRequest = (message: string) => new KaardimangApiError('invalid_request', message);
const readJson = (req: NextRequest) => readJsonObject(req, invalidRequest);
const actionIdOf = (body: Record<string, unknown>) => actionIdFrom(body, ACTION_ID_PATTERN, invalidRequest);
const revisionOf = (body: Record<string, unknown>) => revisionFrom(body, invalidRequest, 'Mängu versioon puudub.');

function roundIdOf(value: string | undefined): string {
  if (typeof value !== 'string' || !ROUND_ID_PATTERN.test(value)) throw new KaardimangApiError('not_found', 'Mänguvooru ei leitud.');
  return value;
}

type RoundParams = { params: Promise<{ roundId: string }> };

export function kaardimangHandlers(scope: KaardimangScope) {
  return {
    overview: {
      GET: (req: NextRequest) => run(async () => getOverview(await contextFor(scope, req)))
    },
    start: {
      POST: (req: NextRequest) => run(async () => {
        const context = await writeContextFor(scope, req);
        const body = await readJson(req);
        return startRound(context, { actionId: actionIdOf(body), viewId: body.viewId, setId: body.setId, level: body.level });
      })
    },
    round: {
      GET: (req: NextRequest, { params }: RoundParams) => run(async () => {
        const { roundId } = await params;
        return getRound(await contextFor(scope, req), roundIdOf(roundId));
      })
    },
    answer: {
      POST: (req: NextRequest, { params }: RoundParams) => run(async () => {
        const { roundId } = await params;
        const context = await writeContextFor(scope, req);
        const body = await readJson(req);
        return answer(context, roundIdOf(roundId), { actionId: actionIdOf(body), revision: revisionOf(body), questionIndex: body.questionIndex, answerId: body.answerId });
      })
    },
    shown: {
      POST: (req: NextRequest, { params }: RoundParams) => run(async () => {
        const { roundId } = await params;
        const context = await writeContextFor(scope, req);
        const body = await readJson(req);
        return markShown(context, roundIdOf(roundId), body.questionIndex);
      })
    },
    // POST { competitionId, kind }: the player closed a one-shot notice. Returns the ones still pending.
    notices: {
      POST: (req: NextRequest) => run(async () => {
        const context = await writeContextFor(scope, req);
        if (context.learner === 'preview') throw new KaardimangApiError('invalid_request', 'Eelvaates teateid ei ole.');
        const body = await readJson(req);
        try {
          markNoticeSeen(context.learner, body.competitionId, body.kind);
        } catch (error) {
          if (error instanceof CompetitionError) throw new KaardimangApiError('invalid_request', error.message);
          throw error;
        }
        return { notices: pendingNotices(context.learner) };
      })
    }
  };
}

async function asParent<T>(work: () => T) {
  if (!await hasParentSession()) throw new KaardimangApiError('unauthorized', 'Vanema sisselogimine on vajalik.');
  try {
    return work();
  } catch (error) {
    if (error instanceof CompetitionError) throw new KaardimangApiError('invalid_request', error.message);
    throw error;
  }
}

// Built once from the rows competitionHistoryRows already read: each summary
// used to re-read its row and work out live standings even for a finished
// competition, only to replace them with the stored results.
function parentCompetitionView() {
  const rows = competitionHistoryRows();
  const today = todayDateString();
  const active = rows.find((row) => row.status === 'active');
  return {
    active: active ? parentCompetitionSummary(active, today) : null,
    history: rows.filter((row) => row.status !== 'active').map((row) => parentCompetitionSummary(row, today)),
    levels: playerLevels()
  };
}

export const parentKaardimangHandlers = {
  overview: {
    GET: () => run(async () => {
      if (!await hasParentSession()) throw new KaardimangApiError('unauthorized', 'Vanema sisselogimine on vajalik.');
      return parentOverview();
    })
  },
  previewReset: {
    POST: (req: NextRequest) => run(async () => {
      if (!await hasParentSession()) throw new KaardimangApiError('unauthorized', 'Vanema sisselogimine on vajalik.');
      actionIdOf(await readJson(req));
      return resetPreview();
    })
  },
  // GET: the open competition, the finished ones and every player's level.
  // POST { action: 'create', title, views, days, rewards? } | { action: 'end', id } (with prizes)
  // | { action: 'cancel', id } (no prizes) | { action: 'delete', id } (gone) | { action: 'extend', id, days }.
  competition: {
    GET: () => run(() => asParent(parentCompetitionView)),
    POST: (req: NextRequest) => run(async () => {
      const body = await readJson(req);
      return asParent(() => {
        if (body.action === 'create') createCompetition({ title: body.title, views: body.views, days: body.days, rewards: body.rewards });
        else if (body.action === 'end') endCompetitionNow(body.id);
        else if (body.action === 'extend') extendCompetition(body.id, body.days);
        else if (body.action === 'cancel') cancelCompetition(body.id);
        else if (body.action === 'delete') deleteCompetition(body.id);
        else throw new CompetitionError('Tundmatu tegevus.');
        return parentCompetitionView();
      });
    })
  },
  // POST { player, level }
  levels: {
    POST: (req: NextRequest) => run(async () => {
      const body = await readJson(req);
      return asParent(() => {
        if (!isPlayer(body.player)) throw new CompetitionError('Vali, kes mängib.');
        setPlayerLevel(body.player, body.level);
        return parentCompetitionView();
      });
    })
  }
};
