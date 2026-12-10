import { stmt } from '@/lib/db';
import type { Learner } from '@/lib/tasks';
import { rewardPolicyByVersion, type RewardPolicyV2 } from '@/lib/server/rewards/policy';
import { sprintAttemptQualifies } from '@/lib/sprintReward';

// One definition of a child's study days, shared by what pays and what is
// shown. The reward projection pays the streak bonus and the parent's streak
// rules over the days that have at least one passing attempt; the streak the
// children see, streak freezes and the days-this-week achievement read the
// same days through studyDates (studyDays.ts). A day with only failed attempts
// is not a study day anywhere (KO decided 10.12: "only passing days,
// everywhere"); a freeze can still cover it in the shown streak.

export type RewardAttempt = {
  id: number;
  clientAttemptId: string | null;
  learner: Learner;
  exerciseId: string;
  runnerId: string;
  score: number;
  questionCount: number;
  completionDate: string;
  effectiveCompletedAt: string;
  rewardPolicyVersion: string;
  subject?: string | null;
  topic?: string | null;
};

// Only authoritative, reward-eligible attempts feed the canonical projection.
// Attempts that were unpermitted, rejected for policy, or held for review are
// 'withheld'/'needs_review' and must never earn points, affect the daily cap or
// decay, contribute to a streak, or throw an unknown-policy error here (RTM-003).
// `deletedAt` is intentionally not a predicate: hiding a history row is only
// a display preference and cannot rewrite canonical accounting.
export function eligibleRewardAttempts(learner: Learner): RewardAttempt[] {
  return stmt(`
    SELECT id, clientAttemptId, learner, exerciseId, runnerId, score, questionCount,
           completionDate, effectiveCompletedAt, rewardPolicyVersion, subject, topic
    FROM attempts
    WHERE learner = ? AND protocolVersion = 2 AND rewardPolicyVersion IS NOT NULL
      AND rewardSettlementStatus = 'eligible'
      AND completionDate IS NOT NULL AND effectiveCompletedAt IS NOT NULL
      AND exerciseId IS NOT NULL AND runnerId IS NOT NULL
  `).all(learner) as RewardAttempt[];
}

export function loadRewardPolicies(attempts: ReadonlyArray<Pick<RewardAttempt, 'rewardPolicyVersion'>>): Map<string, RewardPolicyV2> {
  const versions = new Set(attempts.map((attempt) => attempt.rewardPolicyVersion));
  const policies = new Map<string, RewardPolicyV2>();
  for (const version of versions) {
    const policy = rewardPolicyByVersion(version);
    if (!policy) throw new Error(`Unknown reward policy ${version}.`);
    policies.set(version, policy);
  }
  return policies;
}

// An attempt that passes: learning stars are on in its policy, it reached the
// policy's minimum score, and (for an English sprint) it did the minimum work.
// Only a passing attempt earns study stars or makes its day a study day.
export function attemptPasses(attempt: RewardAttempt, policy: RewardPolicyV2): boolean {
  const scorePercent = attempt.questionCount > 0 ? attempt.score / attempt.questionCount : 0;
  return policy.learning.learningPointsEnabled && scorePercent >= policy.learning.minimumScorePercent &&
    sprintAttemptQualifies(attempt);
}

// The app dates on which the child has at least one passing attempt: exactly
// the days the projection's qualifyingByDate holds.
export function passingStudyDates(learner: Learner): Set<string> {
  const attempts = eligibleRewardAttempts(learner);
  const policies = loadRewardPolicies(attempts);
  const dates = new Set<string>();
  for (const attempt of attempts) {
    if (dates.has(attempt.completionDate)) continue;
    if (attemptPasses(attempt, policies.get(attempt.rewardPolicyVersion)!)) dates.add(attempt.completionDate);
  }
  return dates;
}
