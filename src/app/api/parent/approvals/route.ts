import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { approveTaskAssignment, rejectTaskAssignment } from '@/lib/tasks';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withParent(async (req: NextRequest) => {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const body = jsonBody;
    const assignmentId = Number(body.assignmentId);
    if (!Number.isInteger(assignmentId)) return NextResponse.json({ message: 'Vale tegevus.' }, { status: 400 });
    if (body.action === 'approve') return NextResponse.json(approveTaskAssignment(assignmentId));
    if (body.action === 'reject') return NextResponse.json(rejectTaskAssignment(assignmentId));
    return NextResponse.json({ message: 'Vale tegevus.' }, { status: 400 });
  } catch (error) {
    return publicErrorResponse(error, 'Toimingut ei saanud teha.', 409);
  }
});
