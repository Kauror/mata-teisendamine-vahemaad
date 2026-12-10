import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { getLearningPointSettings, updateLearningPointSettings, type LearningPointSettings } from '@/lib/learningPoints';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async () => {
  return NextResponse.json(getLearningPointSettings());
});

export const POST = withParent(async (req: NextRequest) => {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    updateLearningPointSettings(jsonBody as unknown as LearningPointSettings);
    return NextResponse.json(getLearningPointSettings());
  } catch (error) {
    return publicErrorResponse(error, 'Seadeid ei saanud salvestada.', 400);
  }
});
