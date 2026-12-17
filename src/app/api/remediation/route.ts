import { NextRequest, NextResponse } from 'next/server';
import { assertDeviceMayActAs } from '@/lib/server/deviceAccess';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { isLearner } from '@/lib/learningExercises';
import { getOpenRenderableMistakeCount, RemediationClosedError, startRemediationSession } from '@/lib/remediation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const learner = req.nextUrl.searchParams.get('learner');
  if (!isLearner(learner)) return NextResponse.json({ message: 'Vale laps.' }, { status: 400 });
  return NextResponse.json({ openCount: getOpenRenderableMistakeCount(learner) });
}

export async function POST(req: NextRequest) {
  const jsonBody = await readJsonObjectRequest(req);
  if (jsonBody instanceof NextResponse) return jsonBody;
  const body = jsonBody;
  const learner = body.learner;
  if (!isLearner(learner)) return NextResponse.json({ message: 'Vale laps.' }, { status: 400 });
  const deviceDenied = await assertDeviceMayActAs(req, learner);
  if (deviceDenied) return deviceDenied;

  try {
    return NextResponse.json(startRemediationSession(learner), { status: 201 });
  } catch (error) {
    // Too little to review yet is a normal state of the page, not a failed request.
    if (error instanceof RemediationClosedError) return NextResponse.json({ available: false, message: error.message });
    return publicErrorResponse(error, 'Kordamine ei ole praegu saadaval.', 400);
  }
}
