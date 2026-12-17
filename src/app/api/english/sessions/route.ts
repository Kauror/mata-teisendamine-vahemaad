import { NextRequest, NextResponse } from 'next/server';
import { assertDeviceMayActAs } from '@/lib/server/deviceAccess';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { VOCAB_LEARNER } from '@/lib/vocabulary/constants';
import { vocabErrorResponse } from '@/lib/server/vocabulary/http';
import { startOrResumeSession, VocabNothingToPracticeError } from '@/lib/server/vocabulary/sessions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Starts a study, test or practice session, or returns the one in progress.
// Every lock is checked on the server; the request only names the unit.
export async function POST(req: NextRequest) {
  const jsonBody = await readJsonObjectRequest(req);
  if (jsonBody instanceof NextResponse) return jsonBody;
  const body = jsonBody as { unitId?: unknown; mode?: unknown };
  const deviceDenied = await assertDeviceMayActAs(req, VOCAB_LEARNER);
  if (deviceDenied) return deviceDenied;
  const mode = body.mode;
  if (mode !== 'study' && mode !== 'test' && mode !== 'practice') {
    return NextResponse.json({ code: 'invalid', message: 'Vale harjutusviis.' }, { status: 400 });
  }
  const unitId = typeof body.unitId === 'string' && body.unitId.length <= 64 ? body.unitId : null;
  try {
    return NextResponse.json(startOrResumeSession(VOCAB_LEARNER, { unitId, mode }));
  } catch (error) {
    // Nothing to repeat is a normal state of the page, not a failed request.
    if (error instanceof VocabNothingToPracticeError) return NextResponse.json({ empty: true, message: error.message });
    return vocabErrorResponse(error);
  }
}
