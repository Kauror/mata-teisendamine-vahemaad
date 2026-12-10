import { NextResponse } from 'next/server';
import { withParent } from '@/lib/server/http/parentGuard';
import { VOCAB_LEARNER } from '@/lib/vocabulary/constants';
import { vocabErrorResponse } from '@/lib/server/vocabulary/http';
import { getParentVocabularyOverview } from '@/lib/server/vocabulary/overview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async () => {
  try {
    return NextResponse.json(getParentVocabularyOverview(VOCAB_LEARNER));
  } catch (error) {
    return vocabErrorResponse(error);
  }
});
