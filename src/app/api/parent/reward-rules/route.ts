import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { createRewardRule, listRewardRules } from '@/lib/rewardRules';
import { rewardRuleInputFromBody } from '@/lib/server/http/parentBodies';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async () => {
  return NextResponse.json({ rules: listRewardRules() });
});

export const POST = withParent(async (req: NextRequest) => {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const id = createRewardRule(rewardRuleInputFromBody(jsonBody));
    return NextResponse.json({ id, rules: listRewardRules() }, { status: 201 });
  } catch (error) {
    return publicErrorResponse(error, 'Auhinda ei saanud salvestada.', 400);
  }
});
