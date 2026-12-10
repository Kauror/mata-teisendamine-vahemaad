import db from '@/lib/db';
import { ensureCurrentRewardPolicy } from '@/lib/server/rewards/policy';

// Test helper: turn an attempts row into an eligible v2 attempt completed on
// `date`, which is what makes a day a study day (passingDays.ts). Whether the
// day counts then depends only on the row's score and questionCount.
export function makeEligibleAttempt(attemptId: number, date: string, at = `${date}T10:00:00.000Z`) {
  const { version } = ensureCurrentRewardPolicy();
  db.prepare(`
    UPDATE attempts
    SET protocolVersion = 2, rewardPolicyVersion = ?, rewardSettlementStatus = 'eligible',
        completionDate = ?, effectiveCompletedAt = ?,
        exerciseId = COALESCE(exerciseId, 'test-exercise'), runnerId = COALESCE(runnerId, 'math')
    WHERE id = ?
  `).run(version, date, at, attemptId);
}
