import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { ensureMonthlyPrizeAwarded, getMonthlyPrizeStars, getMonthlyStanding, setMonthlyPrizeStars } from '@/lib/monthlyCompetition';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function payload() {
  ensureMonthlyPrizeAwarded();
  return { prizeStars: getMonthlyPrizeStars(), standing: getMonthlyStanding() };
}

export const GET = withParent(async () => {
  return NextResponse.json(payload());
});

export const POST = withParent(async (req: NextRequest) => {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const body = jsonBody;
    setMonthlyPrizeStars(Number(body.prizeStars));
    return NextResponse.json(payload());
  } catch (error) {
    return publicErrorResponse(error, 'Auhinda ei saanud salvestada.', 400);
  }
});
