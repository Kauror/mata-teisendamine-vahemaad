import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { withParent } from '@/lib/server/http/parentGuard';
import { VOCAB_LEARNER } from '@/lib/vocabulary/constants';
import { vocabErrorResponse } from '@/lib/server/vocabulary/http';
import { getParentUnitWords } from '@/lib/server/vocabulary/overview';
import { deleteUnit, getUnit, patchUnit, VocabNotFoundError } from '@/lib/server/vocabulary/units';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export const GET = withParent(async (_req: NextRequest, { params }: Params) => {
  const { id } = await params;
  try {
    if (!getUnit(id)) throw new VocabNotFoundError('Õppetükki ei leitud.');
    return NextResponse.json(getParentUnitWords(VOCAB_LEARNER, id));
  } catch (error) {
    return vocabErrorResponse(error);
  }
});

export const PATCH = withParent(async (req: NextRequest, { params }: Params) => {
  const { id } = await params;
  const jsonBody = await readJsonObjectRequest(req);
  if (jsonBody instanceof NextResponse) return jsonBody;
  const body = jsonBody as { unitNumber?: unknown; title?: unknown; published?: unknown; manualUnlock?: unknown };
  try {
    return NextResponse.json({ unit: patchUnit(VOCAB_LEARNER, id, body) });
  } catch (error) {
    return vocabErrorResponse(error);
  }
});

export const DELETE = withParent(async (_req: NextRequest, { params }: Params) => {
  const { id } = await params;
  try {
    deleteUnit(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return vocabErrorResponse(error);
  }
});
