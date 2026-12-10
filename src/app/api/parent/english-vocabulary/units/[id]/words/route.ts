import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { withParent } from '@/lib/server/http/parentGuard';
import { vocabErrorResponse } from '@/lib/server/vocabulary/http';
import { addWord } from '@/lib/server/vocabulary/units';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withParent(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const jsonBody = await readJsonObjectRequest(req);
  if (jsonBody instanceof NextResponse) return jsonBody;
  const body = jsonBody as Record<string, unknown>;
  try {
    return NextResponse.json({ word: addWord(id, body) }, { status: 201 });
  } catch (error) {
    return vocabErrorResponse(error);
  }
});
