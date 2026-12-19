import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { getTeamGoal, getTeamGoalSettings, setTeamGoalSettings } from '@/lib/teamGoal';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function payload() {
  return { settings: getTeamGoalSettings(), week: getTeamGoal() };
}

export const GET = withParent(async () => NextResponse.json(payload()));

export const POST = withParent(async (req: NextRequest) => {
  try {
    const body = await readJsonObjectRequest(req);
    if (body instanceof NextResponse) return body;
    setTeamGoalSettings({
      enabled: body.enabled,
      target: body.target,
      minEach: body.minEach,
      rewardStars: body.rewardStars,
      holidayDouble: body.holidayDouble
    });
    return NextResponse.json(payload());
  } catch (error) {
    return publicErrorResponse(error, 'Ühist eesmärki ei saanud salvestada.', 400);
  }
});
