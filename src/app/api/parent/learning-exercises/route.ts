import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import {
  getLearningExerciseCatalog,
  isLearner,
  isLearningExerciseStatus,
  updateChildLearningExerciseStatus
} from '@/lib/learningExercises';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async () => {
  return NextResponse.json({ exercises: getLearningExerciseCatalog() });
});

export const PATCH = withParent(async (req: NextRequest) => {
  const jsonBody = await readJsonObjectRequest(req);
  if (jsonBody instanceof NextResponse) return jsonBody;
  const body = jsonBody;
  const exerciseId = typeof body.exerciseId === 'string' ? body.exerciseId : '';
  const learner = body.learner;
  const status = body.status;

  if (!exerciseId || !isLearner(learner) || !isLearningExerciseStatus(status)) {
    return NextResponse.json({ message: 'Vigane harjutuse muudatus.' }, { status: 400 });
  }

  try {
    updateChildLearningExerciseStatus(exerciseId, learner, status);
    return NextResponse.json({ exercises: getLearningExerciseCatalog() });
  } catch (error) {
    return publicErrorResponse(error, 'Harjutust ei saanud muuta.', 400);
  }
});
