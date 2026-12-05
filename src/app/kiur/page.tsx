import ChildHomeDashboard from '@/app/components/ChildHomeDashboard';
import { childExerciseCards } from '@/lib/childExerciseCards';
import { getCompletedExerciseCountsToday } from '@/lib/exerciseCompletion';
import { getActiveLearningExercises, getLearningExerciseCatalog, selectTodaysLearningExercises } from '@/lib/learningExercises';
import { getRemediationStatus } from '@/lib/remediation';
import { childLoodusopetusHref } from '@/lib/server/textbook/entry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default function KiurPage() {
  // The full catalogue (not just the active pool) so a fixed exercise the
  // parent hid stays hidden — getActiveLearningExercises already drops it.
  const catalogue = getLearningExerciseCatalog();
  const exercises = childExerciseCards('kiur', selectTodaysLearningExercises(getActiveLearningExercises('kiur'), 'kiur'), catalogue);
  const completedExerciseCounts = getCompletedExerciseCountsToday('kiur', exercises);
  // Only what is due today: smart review keeps a right answer away until its
  // next review day (see REMEDIATION_REVIEW_INTERVAL_DAYS).
  const remediation = getRemediationStatus('kiur');
  const remediationHref = remediation.opens ? '/kiur/kordamine' : undefined;

  return (
    <ChildHomeDashboard
      child={{ learner: 'kiur', name: 'Kiur', avatar: '👦' }}
      exercises={exercises}
      remediationHref={remediationHref}
      remediationCount={remediation.dueCount}
      remediationReviewCount={remediation.reviewCount}
      completedExerciseCounts={completedExerciseCounts}
      loodusopetusHref={childLoodusopetusHref('kiur') ?? undefined}
    />
  );
}
