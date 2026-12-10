import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { listOfflineTaskReviews, resolveOfflineTaskReview } from '@/lib/offline/server/taskReviews';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async () => {
  return NextResponse.json({ reviews: listOfflineTaskReviews() });
});

export const POST = withParent(async (req: NextRequest) => {
  const jsonBody = await readJsonObjectRequest(req);
  if (jsonBody instanceof NextResponse) return jsonBody;
  const body = jsonBody;
  if (typeof body.clientActionId !== 'string' || (body.action !== 'approve' && body.action !== 'reject')) return NextResponse.json({ message: 'Vale tegevus.' }, { status: 400 });
  try { return NextResponse.json(resolveOfflineTaskReview(body.clientActionId, body.action)); }
  catch (error) { return publicErrorResponse(error, 'Toiming ebaõnnestus.', 409); }
});
