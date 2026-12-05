import { NextRequest, NextResponse } from 'next/server';
import { deviceDecision } from '@/lib/server/deviceAccess';
import { hasParentSession } from '@/lib/parentAuth';
import { parseLearner, readJsonObject, runJsonRoute, serverErrorResponse } from '@/lib/server/http/responses';
import { chooseCompanion, KM_LEARNERS, KmSettingsError, KmShopError, saveSettings, setCapLift } from '@/lib/server/korrutusmang/game';
import { parentKorrutusmangOverview } from '@/lib/server/korrutusmang/parent';
import { finishKorrutusmangRound, getKorrutusmangOverview, KorrutusmangCapError, KorrutusmangError, playKorrutusmangDuel } from '@/lib/server/korrutusmang/store';
import type { KmLearner } from '@/lib/korrutusmang/types';

// HTTP glue for the Korrutusmäng routes. Child routes (/api/korrutusmang…?player=kiur|kirsi)
// act for a child; /api/parent/korrutusmang needs a parent session. The
// middleware already enforces the family session, parent CSRF for
// /api/parent/* writes and the peek read-only rule for child writes.

class KmForbidden extends Error {}
class KmUnauthorized extends Error {}

function learnerOf(req: NextRequest): KmLearner {
  const learner = parseLearner(new URL(req.url).searchParams.get('player'));
  if (!learner) throw new KorrutusmangError('Vali, kes mängib.');
  return learner;
}

function errorResponse(error: unknown) {
  if (error instanceof KorrutusmangError || error instanceof KmSettingsError || error instanceof KmShopError) {
    return NextResponse.json({ code: 'invalid_request', message: error.message }, { status: 400 });
  }
  if (error instanceof KorrutusmangCapError) return NextResponse.json({ code: 'daily_cap', message: error.message }, { status: 409 });
  if (error instanceof KmForbidden) return NextResponse.json({ code: 'forbidden', message: error.message }, { status: 403 });
  if (error instanceof KmUnauthorized) return NextResponse.json({ code: 'unauthorized', message: error.message }, { status: 401 });
  return serverErrorResponse('Korrutusmäng', error);
}

// Child writes: a device bound to the other child may not play as this one.
async function childWrite<T>(req: NextRequest, work: (learner: KmLearner, body: Record<string, unknown>) => T) {
  const learner = learnerOf(req);
  const decision = await deviceDecision(req, learner);
  if (!decision.ok) throw new KmForbidden(decision.message);
  const body = await readJsonObject(req, (message) => new KorrutusmangError(message));
  return work(learner, body);
}

async function asParent<T>(work: () => T) {
  if (!await hasParentSession()) throw new KmUnauthorized('Vanema sisselogimine on vajalik.');
  return work();
}

export const korrutusmangHandlers = {
  overview: {
    GET: (req: NextRequest) => runJsonRoute(() => getKorrutusmangOverview(learnerOf(req)), errorResponse)
  },
  // POST { clientRoundId, levelId, seed, startedAt, answers: [{ questionIndex, answer, ms }], review? }
  finish: {
    POST: (req: NextRequest) => runJsonRoute(() => childWrite(req, (learner, body) => finishKorrutusmangRound(learner, body)), errorResponse)
  },
  // POST { action: 'start' | 'answer', duelId?, clientRoundId, seed, world, startedAt, answers }
  duel: {
    POST: (req: NextRequest) => runJsonRoute(() => childWrite(req, (learner, body) => playKorrutusmangDuel(learner, body)), errorResponse)
  },
  // POST { companionId }: buy (when needed) and choose an animal friend.
  companion: {
    POST: (req: NextRequest) => runJsonRoute(() => childWrite(req, (learner, body) => {
      chooseCompanion(learner, body.companionId);
      return getKorrutusmangOverview(learner);
    }), errorResponse)
  }
};

export const parentKorrutusmangHandlers = {
  // GET: settings, each child's progress and facts, the week.
  // POST { action: 'settings', ...values } | { action: 'lift' | 'unlift', learner }
  overview: {
    GET: () => runJsonRoute(() => asParent(() => parentKorrutusmangOverview()), errorResponse),
    POST: (req: NextRequest) => runJsonRoute(async () => {
      const body = await readJsonObject(req, (message) => new KorrutusmangError(message));
      return asParent(() => {
        if (body.action === 'settings') saveSettings(body);
        else if (body.action === 'lift' || body.action === 'unlift') {
          if (!KM_LEARNERS.includes(body.learner as KmLearner)) throw new KorrutusmangError('Vali laps.');
          setCapLift(body.learner as KmLearner, body.action === 'lift');
        } else throw new KorrutusmangError('Tundmatu tegevus.');
        return parentKorrutusmangOverview();
      });
    }, errorResponse)
  }
};
