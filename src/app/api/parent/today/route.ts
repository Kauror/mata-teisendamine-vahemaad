import { NextResponse } from 'next/server';
import { childExerciseCards } from '@/lib/childExerciseCards';
import { getCompletedExerciseCountsToday } from '@/lib/exerciseCompletion';
import { getActiveLearningExercises, getLearningExerciseCatalog, selectTodaysLearningExercises } from '@/lib/learningExercises';
import { withParent } from '@/lib/server/http/parentGuard';
import { parentTodayChild, type ParentToday } from '@/lib/parentToday';
import { getChildDashboard, todayDateString } from '@/lib/tasks';
import { LEARNERS } from '@/lib/shared/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';


// The parent's "Täna": each child's exercises and tasks for today, read the
// same way as the child's own page (/kiur, /kirsi) so the two always agree.
export const GET = withParent(async () => {
  const date = todayDateString();
  const catalogue = getLearningExerciseCatalog();
  const children = {} as ParentToday['children'];
  for (const learner of LEARNERS) {
    const exercises = childExerciseCards(learner, selectTodaysLearningExercises(getActiveLearningExercises(learner), learner), catalogue);
    const counts = getCompletedExerciseCountsToday(learner, exercises);
    const dashboard = getChildDashboard(learner, date);
    children[learner] = parentTodayChild(learner, dashboard.balance, exercises, counts, dashboard.tasks);
  }
  return NextResponse.json({ date, children } satisfies ParentToday);
});
