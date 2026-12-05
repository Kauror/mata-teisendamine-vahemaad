import { NextRequest, NextResponse } from 'next/server';
import { deviceDecision } from '@/lib/server/deviceAccess';
import { parseLearner, readJsonObject, runJsonRoute, serverErrorResponse } from '@/lib/server/http/responses';
import { finishKorrutusmangRound, getKorrutusmangOverview, KorrutusmangError } from '@/lib/server/korrutusmang/store';
import type { KmLearner } from '@/lib/korrutusmang/types';

// HTTP glue for the Korrutusmäng child routes (/api/korrutusmang?player=kiur|kirsi).
// The middleware already enforces the family session and the peek read-only
// rule for child writes (lib/peekMode.ts).

class KmForbidden extends Error {}

function learnerOf(req: NextRequest): KmLearner {
  const learner = parseLearner(new URL(req.url).searchParams.get('player'));
  if (!learner) throw new KorrutusmangError('Vali, kes mängib.');
  return learner;
}

function errorResponse(error: unknown) {
  if (error instanceof KorrutusmangError) return NextResponse.json({ code: 'invalid_request', message: error.message }, { status: 400 });
  if (error instanceof KmForbidden) return NextResponse.json({ code: 'forbidden', message: error.message }, { status: 403 });
  return serverErrorResponse('Korrutusmäng', error);
}

export const korrutusmangHandlers = {
  overview: {
    GET: (req: NextRequest) => runJsonRoute(() => getKorrutusmangOverview(learnerOf(req)), errorResponse)
  },
  // POST { clientRoundId, levelId, seed, startedAt, answers: [{ questionIndex, answer }] }
  finish: {
    POST: (req: NextRequest) => runJsonRoute(async () => {
      const learner = learnerOf(req);
      // A device bound to the other child may not play as this one.
      const decision = await deviceDecision(req, learner);
      if (!decision.ok) throw new KmForbidden(decision.message);
      const body = await readJsonObject(req, (message) => new KorrutusmangError(message));
      return finishKorrutusmangRound(learner, body);
    }, errorResponse)
  }
};
