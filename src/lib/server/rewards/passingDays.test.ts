import { beforeEach, describe, expect, it } from 'vitest';
import db from '@/lib/db';
import { addAppDays } from '@/lib/appDate';
import { studyDates } from '@/lib/studyDays';
import { eligibleRewardAttempts, loadRewardPolicies, passingStudyDates } from '@/lib/server/rewards/passingDays';
import { projectCanonicalRewardsPure } from '@/lib/server/rewards/projection';
import { makeEligibleAttempt } from '@/lib/server/rewards/passingDays.fixture';

// The days the children see as study days must be exactly the days the reward
// projection pays its streak over (qualifyingByDate). With a streak bonus on
// every day, each qualifying day gets one 'streak:standard' component, so the
// projection's qualifying days can be read back from its output.

const learner = 'kiur' as const;

function seededRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

beforeEach(() => {
  db.pragma('foreign_keys = OFF');
  db.exec('DELETE FROM study_attempt_rewards; DELETE FROM attempts;');
  db.pragma('foreign_keys = ON');
});

function insertAttempt(date: string, score: number, questionCount: number, status = 'eligible') {
  const id = Number(db.prepare(`
    INSERT INTO attempts (createdAt, category, difficulty, questionCount, score, elapsedSeconds, questions, learner, subject, topic)
    VALUES (?, 'Korrutamine', 'Lihtne', ?, ?, 60, '[]', ?, 'matemaatika', 'arvutamine')
  `).run(`${date}T10:00:00.000Z`, questionCount, score, learner).lastInsertRowid);
  makeEligibleAttempt(id, date);
  if (status !== 'eligible') db.prepare('UPDATE attempts SET rewardSettlementStatus = ? WHERE id = ?').run(status, id);
}

function projectionStreakDays() {
  const attempts = eligibleRewardAttempts(learner);
  const policies = new Map([...loadRewardPolicies(attempts)].map(([version, policy]) => [
    version,
    { ...policy, rules: [], learning: { ...policy.learning, streakBonusEnabled: true, streakBonusAmount: 1, streakIntervalDays: 1 } }
  ]));
  return new Set(projectCanonicalRewardsPure(attempts, policies)
    .filter((component) => component.componentKey === 'streak:standard')
    .map((component) => component.effectiveDate));
}

describe('passing study days', () => {
  it('match the days the projection pays its streak over, on random histories', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      db.exec('DELETE FROM attempts;');
      const random = seededRandom(seed);
      for (let day = 0; day < 30; day += 1) {
        const date = addAppDays('2026-11-01', day);
        const count = Math.floor(random() * 4);
        for (let index = 0; index < count; index += 1) {
          const questionCount = random() < 0.1 ? 0 : 5 + Math.floor(random() * 11);
          const score = Math.floor(random() * (questionCount + 1));
          const status = random() < 0.1 ? 'needs_review' : 'eligible';
          insertAttempt(date, score, questionCount, status);
        }
      }
      const expected = projectionStreakDays();
      expect(passingStudyDates(learner)).toEqual(expected);
      expect(studyDates(learner)).toEqual(expected);
    }
  });

  it('leave out a day with only failed attempts and one held for review', () => {
    insertAttempt('2026-11-01', 4, 5);
    insertAttempt('2026-11-02', 1, 5);
    insertAttempt('2026-11-03', 5, 5, 'needs_review');
    insertAttempt('2026-11-04', 2, 5);
    insertAttempt('2026-11-04', 3, 5);
    expect([...studyDates(learner)].sort()).toEqual(['2026-11-01', '2026-11-04']);
  });
});
