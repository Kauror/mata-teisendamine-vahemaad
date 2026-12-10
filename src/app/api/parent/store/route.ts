import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { createStoreItem, getParentStoreDashboard } from '@/lib/store';
import { storeItemInputFromBody } from '@/lib/server/http/parentBodies';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async () => {
  return NextResponse.json(getParentStoreDashboard());
});

export const POST = withParent(async (req: NextRequest) => {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const id = createStoreItem(storeItemInputFromBody(jsonBody));
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return publicErrorResponse(error, 'Poe eset ei saanud salvestada.', 400);
  }
});
