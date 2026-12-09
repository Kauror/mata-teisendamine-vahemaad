import { describe, expect, it } from 'vitest';
import {
  CURRENT_EXPECTED_QUESTION_COUNTS,
  CURRENT_SCORE_TIERS,
  CURRENT_UNCAPPED_RUNNER_IDS,
  snapshotCurrentRewardPolicy,
  type RewardPolicyV2
} from '@/lib/server/rewards/policy';
import { projectCanonicalRewardsPure, type ProjectionAttempt } from '@/lib/server/rewards/projection';
import { UNIT_TEST_RUNNER_ID } from '@/lib/server/unitTests/store';
import { REMEDIATION_MIN_OPEN_MISTAKES, REMEDIATION_RUNNER_ID } from '@/lib/remediation';

// Audit 2026-12-04:
// #9  a kontrolltöö is back-dated to its hand-in time and used to take that
//     day's cap room, clawing stars back from the day's later exercises (the
//     child saw "+1 ⭐" and the balance did not move). It is now paid outside
//     the daily cap.
// #10 Loodusõpetus with 10 instead of 25 tasks and a Kordamine round of 5
//     instead of 15 paid a full star. A Loodusõpetus session shorter than 10
//     now pays in proportion; Kordamine keeps a full value (its length
//     follows the child's open mistakes; parent's decision).
// Code review 5.12: since smart review one due review opens Kordamine, so a
//     round can be 1 to 4 questions. Kordamine is now scaled against 5 (the
//     old opening threshold): every round the old rule could open still pays
//     in full, a shorter one pays in proportion.
// Both live in a new reward policy version; attempts stamped with an older one
// keep exactly the stars they had.

const learning = {
  baseValue: 1, decayStep: 0.1, minimumValue: 0, dailyCap: 2, minimumScorePercent: 0.5,
  learningPointsEnabled: true, streakIntervalDays: 7, streakBonusAmount: 1, streakBonusEnabled: false
};
// The policy shape that was live before this change (B8, 20.11).
const previous: RewardPolicyV2 = {
  schemaVersion: 2,
  learning: { ...learning, scoreTiers: CURRENT_SCORE_TIERS, expectedQuestionCounts: { math: 15, 'math:tekstulesanded': 5 } },
  rules: []
};
const current: RewardPolicyV2 = {
  schemaVersion: 2,
  learning: { ...learning, scoreTiers: CURRENT_SCORE_TIERS, expectedQuestionCounts: CURRENT_EXPECTED_QUESTION_COUNTS, uncappedRunnerIds: CURRENT_UNCAPPED_RUNNER_IDS },
  rules: []
};
const policies = new Map([['previous', previous], ['current', current]]);

function attempt(id: number, hour: number, options: Partial<ProjectionAttempt> = {}): ProjectionAttempt {
  const completed = `2026-12-03T${String(hour).padStart(2, '0')}:00:00.000Z`;
  return {
    id, clientAttemptId: `c-${id}`, learner: 'kiur', exerciseId: `exercise-${id}`, runnerId: 'math', score: 15, questionCount: 15,
    completionDate: '2026-12-03', effectiveCompletedAt: completed, rewardPolicyVersion: 'current', topic: 'ring-ja-ringjoon', ...options
  };
}

function studyOf(rows: ProjectionAttempt[]) {
  const components = projectCanonicalRewardsPure(rows, policies);
  return rows.map((row) => components.find((component) => component.attemptId === row.id && component.componentKey === 'study')?.amount);
}

describe('kontrolltöö stars outside the daily cap (#9)', () => {
  it('the live policy names the kontrolltöö runner', () => {
    expect(CURRENT_UNCAPPED_RUNNER_IDS).toEqual([UNIT_TEST_RUNNER_ID]);
    expect(snapshotCurrentRewardPolicy().learning.uncappedRunnerIds).toEqual([UNIT_TEST_RUNNER_ID]);
  });

  it('a back-dated kontrolltöö no longer claws stars back from later exercises', () => {
    const exercises = [attempt(1, 9), attempt(2, 10)];
    const unitTest = attempt(3, 8, { runnerId: UNIT_TEST_RUNNER_ID, exerciseId: 'kiur.english.vocabulary', score: 20, questionCount: 20, topic: 'kontrolltoo' });
    // The day is at its cap of 2 before the test is approved.
    expect(studyOf(exercises)).toEqual([1, 1]);
    // Under the previous policy the test took the cap room: +1 for the test,
    // -1 for the 10:00 exercise, so the balance did not move.
    expect(studyOf([...exercises, { ...unitTest, rewardPolicyVersion: 'previous' }].map((row) => ({ ...row, rewardPolicyVersion: 'previous' })))).toEqual([1, 0, 1]);
    // Now the test is paid on top and the exercises keep their stars.
    expect(studyOf([...exercises, unitTest])).toEqual([1, 1, 1]);
  });

  it('is paid in full even on a day already past the cap, and keeps the score tiers', () => {
    const day = [attempt(1, 9), attempt(2, 10), attempt(3, 11)];
    const passed = attempt(4, 12, { runnerId: UNIT_TEST_RUNNER_ID, score: 20, questionCount: 20 });
    const partial = attempt(5, 13, { runnerId: UNIT_TEST_RUNNER_ID, exerciseId: 'other-test', score: 12, questionCount: 20 });
    expect(studyOf([...day, passed, partial])).toEqual([1, 1, 0, 1, 0.5]);
  });

  it('other runners stay capped', () => {
    expect(studyOf([attempt(1, 9), attempt(2, 10), attempt(3, 11, { runnerId: 'kiur-reading', questionCount: 5, score: 5 })])).toEqual([1, 1, 0]);
  });
});

describe('short sessions pay in proportion (#10)', () => {
  it('scales Loodusõpetus below 10 tasks and leaves a 5-question Kordamine round at full value', () => {
    expect(CURRENT_EXPECTED_QUESTION_COUNTS).toEqual({ math: 15, 'math:tekstulesanded': 5, 'kiur-science': 10, remediation: 5 });
    const rows = [
      attempt(1, 9, { runnerId: 'kiur-science', exerciseId: 'kiur.science.loodusopetus', score: 10, questionCount: 10, topic: 'segaharjutus' }),
      attempt(2, 9, { runnerId: 'kiur-science', exerciseId: 'science-b', score: 25, questionCount: 25, topic: 'segaharjutus' }),
      attempt(3, 9, { runnerId: 'kiur-science', exerciseId: 'science-c', score: 1, questionCount: 1, topic: 'segaharjutus' }),
      attempt(4, 9, { runnerId: REMEDIATION_RUNNER_ID, exerciseId: 'kordamine-a', score: 15, questionCount: 15, topic: 'kordamine' }),
      attempt(5, 9, { runnerId: REMEDIATION_RUNNER_ID, exerciseId: 'kordamine-b', score: 5, questionCount: 5, topic: 'kordamine' })
    ];
    const components = projectCanonicalRewardsPure(rows, new Map([['current', { ...current, learning: { ...current.learning, dailyCap: 100 } }]]));
    const study = (id: number) => components.find((component) => component.attemptId === id && component.componentKey === 'study')?.amount;
    expect(study(1)).toBe(1);
    // A longer session still pays one study value, as before.
    expect(study(2)).toBe(1);
    expect(study(3)).toBe(0.1);
    expect(study(4)).toBe(1);
    expect(study(5)).toBe(1);
  });

  it('pays a Kordamine round shorter than 5 questions in proportion (code review 5.12)', () => {
    expect(CURRENT_EXPECTED_QUESTION_COUNTS[REMEDIATION_RUNNER_ID]).toBe(REMEDIATION_MIN_OPEN_MISTAKES);
    const rows = [1, 2, 3, 4, 6].map((count, index) =>
      attempt(index + 1, 9, { runnerId: REMEDIATION_RUNNER_ID, exerciseId: `kordamine-${count}`, score: count, questionCount: count, topic: 'kordamine' }));
    const components = projectCanonicalRewardsPure(rows, new Map([['current', { ...current, learning: { ...current.learning, dailyCap: 100 } }]]));
    const study = rows.map((row) => components.find((component) => component.attemptId === row.id && component.componentKey === 'study')?.amount);
    expect(study).toEqual([0.2, 0.4, 0.6, 0.8, 1]);
  });

  it('a short Kordamine round stamped with the policy before this change keeps its full star', () => {
    const before: RewardPolicyV2 = { ...current, learning: { ...current.learning, expectedQuestionCounts: { math: 15, 'math:tekstulesanded': 5, 'kiur-science': 10 } } };
    const rows = [attempt(1, 9, { runnerId: REMEDIATION_RUNNER_ID, exerciseId: 'k', score: 1, questionCount: 1, rewardPolicyVersion: 'before' })];
    const components = projectCanonicalRewardsPure(rows, new Map([['before', before]]));
    expect(components.find((component) => component.componentKey === 'study')?.amount).toBe(1);
  });

  it('keeps the full value for attempts stamped with the previous policy', () => {
    const rows = [
      attempt(1, 9, { runnerId: 'kiur-science', score: 1, questionCount: 1, rewardPolicyVersion: 'previous' }),
      attempt(2, 9, { runnerId: REMEDIATION_RUNNER_ID, exerciseId: 'k', score: 5, questionCount: 5, rewardPolicyVersion: 'previous' })
    ];
    expect(studyOf(rows)).toEqual([1, 1]);
  });
});
