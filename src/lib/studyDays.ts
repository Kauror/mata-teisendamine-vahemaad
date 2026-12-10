import { passingStudyDates } from '@/lib/server/rewards/passingDays';
import type { Learner } from '@/lib/tasks';

// The set of app days a child studied on: days with at least one passing
// attempt, the same days the reward projection pays its streak over (see
// passingDays.ts). Shared by the shown streak, streak freezes and the
// days-this-week count, which need the same answer to spot a gap — keeping one
// definition stops them drifting apart.
export function studyDates(learner: Learner): Set<string> {
  return passingStudyDates(learner);
}
