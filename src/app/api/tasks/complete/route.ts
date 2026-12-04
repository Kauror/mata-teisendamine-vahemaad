import { NextRequest, NextResponse } from 'next/server';
import { assertDeviceMayActAs } from '@/lib/server/deviceAccess';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { parseLearner, publicErrorResponse } from '@/lib/server/http/responses';
import { completeTaskAssignment } from '@/lib/tasks';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const body = jsonBody;
    const learner = parseLearner(body.learner);
    const assignmentId = Number(body.assignmentId);
    if (!learner || !Number.isInteger(assignmentId)) {
      return NextResponse.json({ message: 'Vale tegevus.' }, { status: 400 });
    }
    const deviceDenied = await assertDeviceMayActAs(req, learner);
    if (deviceDenied) return deviceDenied;
    return NextResponse.json(completeTaskAssignment(assignmentId, learner));
  } catch (error) {
    return publicErrorResponse(error, 'Tegevust ei saanud märkida.', 409);
  }
}
