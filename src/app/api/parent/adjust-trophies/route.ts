import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { parseLearner, publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { adjustTrophies } from '@/lib/monthlyCompetition';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withParent(async (req: NextRequest) => {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const body = jsonBody;
    const learner = parseLearner(body.learner);
    if (!learner) return NextResponse.json({ message: 'Vale laps.' }, { status: 400 });
    const standing = adjustTrophies(learner, Number(body.amount), String(body.reason || ''));
    return NextResponse.json({ standing });
  } catch (error) {
    return publicErrorResponse(error, 'Karikaid ei saanud muuta.', 400);
  }
});
