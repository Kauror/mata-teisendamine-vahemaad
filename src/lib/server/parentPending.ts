import db from '@/lib/db';
import { countOfflineTaskReviews } from '@/lib/offline/server/taskReviews';
import { countHeldRewardAttempts } from '@/lib/server/rewards/projection';
import { pendingReviewCount } from '@/lib/server/unitTests/store';

// Everything the parent's "Vajab sinu otsust" card lists, as one number:
// chores waiting for a yes, offline chores to review, held exercise stars and
// handed-in kontrolltööd. The home page shows it on the parent link so the
// parent notices without opening the parent area. Counted in SQL: the home
// page asks on every load and needs only the number (audit 4.12 P3).
export function parentDecisionCount(): number {
  const approvals = (db.prepare("SELECT COUNT(*) AS count FROM task_instance_assignments WHERE status = 'pending_approval'").get() as { count: number }).count;
  return approvals + countOfflineTaskReviews() + countHeldRewardAttempts() + pendingReviewCount();
}
