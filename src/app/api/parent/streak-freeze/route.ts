import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { parseLearner, publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { getStreakFreezeState, grantStreakFreeze, settleStreakFreezes } from '@/lib/streakFreeze';
import { LEARNERS } from '@/lib/shared/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';


export const GET = withParent(async () => {
  // Settle before reporting so the parent sees the same state the child does.
  for (const learner of LEARNERS) settleStreakFreezes(learner);
  return NextResponse.json({
    kiur: getStreakFreezeState('kiur'),
    kirsi: getStreakFreezeState('kirsi')
  });
});

export const POST = withParent(async (req: NextRequest) => {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const body = jsonBody;
    const learner = parseLearner(body.learner);
    if (!learner) return NextResponse.json({ message: 'Vale laps.' }, { status: 400 });
    grantStreakFreeze(learner);
    return NextResponse.json({ state: getStreakFreezeState(learner) });
  } catch (error) {
    return publicErrorResponse(error, 'Külmutust ei saanud anda.', 409);
  }
});
