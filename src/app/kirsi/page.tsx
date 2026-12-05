import ChildHomeDashboard from '@/app/components/ChildHomeDashboard';
import { childExerciseCards } from '@/lib/childExerciseCards';
import { getCompletedExerciseCountsToday } from '@/lib/exerciseCompletion';
import { getActiveLearningExercises, getLearningExerciseCatalog, selectTodaysLearningExercises } from '@/lib/learningExercises';
import { getRemediationStatus } from '@/lib/remediation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default function KirsiPage() {
  // See KiurPage: the full catalogue keeps a hidden fixed exercise hidden.
  const catalogue = getLearningExerciseCatalog();
  const exercises = childExerciseCards('kirsi', selectTodaysLearningExercises(getActiveLearningExercises('kirsi'), 'kirsi'), catalogue);
  const completedExerciseCounts = getCompletedExerciseCountsToday('kirsi', exercises);
  // Only what is due today: smart review keeps a right answer away until its
  // next review day (see REMEDIATION_REVIEW_INTERVAL_DAYS).
  const remediation = getRemediationStatus('kirsi');
  const remediationHref = remediation.opens ? '/kirsi/kordamine' : undefined;

  return (
    <ChildHomeDashboard
      child={{ learner: 'kirsi', name: 'Kirsi', avatar: '👧' }}
      exercises={exercises}
      remediationHref={remediationHref}
      remediationCount={remediation.dueCount}
      remediationReviewCount={remediation.reviewCount}
      completedExerciseCounts={completedExerciseCounts}
    />
  );
}
