import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { deleteRewardRule, listRewardRules, updateRewardRule } from '@/lib/rewardRules';
import { rewardRuleInputFromBody } from '@/lib/server/http/parentBodies';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function ruleId(params: Promise<{ id: string }>) {
  const { id } = await params;
  const value = Number(id);
  return Number.isInteger(value) ? value : null;
}

export const PUT = withParent(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const id = await ruleId(params);
  if (!id) return NextResponse.json({ message: 'Vale auhind.' }, { status: 400 });
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    updateRewardRule(id, rewardRuleInputFromBody(jsonBody));
    return NextResponse.json({ rules: listRewardRules() });
  } catch (error) {
    return publicErrorResponse(error, 'Auhinda ei saanud muuta.', 400);
  }
});

export const DELETE = withParent(async (_: Request, { params }: { params: Promise<{ id: string }> }) => {
  const id = await ruleId(params);
  if (!id) return NextResponse.json({ message: 'Vale auhind.' }, { status: 400 });
  deleteRewardRule(id);
  return NextResponse.json({ rules: listRewardRules() });
});
