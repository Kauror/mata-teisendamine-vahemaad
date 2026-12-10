import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { parseLearner, publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { manualPointAdjustment } from '@/lib/tasks';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withParent(async (req: NextRequest) => {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const body = jsonBody;
    const learner = parseLearner(body.learner);
    const amount = Number(body.amount);
    if (!learner) return NextResponse.json({ message: 'Vale laps.' }, { status: 400 });
    return NextResponse.json(manualPointAdjustment(learner, amount, String(body.reason || '')));
  } catch (error) {
    return publicErrorResponse(error, 'Punkte ei saanud muuta.', 400);
  }
});
