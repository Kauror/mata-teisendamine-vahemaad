import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { withParent } from '@/lib/server/http/parentGuard';
import { vocabErrorResponse } from '@/lib/server/vocabulary/http';
import { createUnit } from '@/lib/server/vocabulary/units';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Mutations under /api/parent are also guarded by the middleware (parent
// session + CSRF token); the route checks the session again.
export const POST = withParent(async (req: NextRequest) => {
  const jsonBody = await readJsonObjectRequest(req);
  if (jsonBody instanceof NextResponse) return jsonBody;
  const body = jsonBody as { unitNumber?: unknown; title?: unknown };
  try {
    return NextResponse.json({ unit: createUnit({ unitNumber: body.unitNumber, title: body.title }) }, { status: 201 });
  } catch (error) {
    return vocabErrorResponse(error);
  }
});
