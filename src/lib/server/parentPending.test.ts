import { describe, expect, it } from 'vitest';
import db from '@/lib/db';
import { countOfflineTaskReviews, listOfflineTaskReviews } from '@/lib/offline/server/taskReviews';
import { countHeldRewardAttempts, listHeldRewardAttempts } from '@/lib/server/rewards/projection';
import { parentDecisionCount } from '@/lib/server/parentPending';

// Audit 4.12 P3: the home page's "Vajab sinu otsust" number is counted in SQL
// instead of loading the full review lists, and must stay the same number.
describe('parentDecisionCount', () => {
  it('counts exactly what the parent lists hold', () => {
    const action = db.prepare(`INSERT INTO offline_task_actions (clientActionId, learner, actionType, taskDate, snapshotJson, status, createdAt)
      VALUES (?, ?, 'complete', '2026-12-01', '{"title":"Koristamine","points":3}', ?, '2026-12-01T10:00:00.000Z')`);
    action.run('a1', 'kiur', 'needs_review');
    action.run('a2', 'kirsi', 'needs_review');
    action.run('a3', 'kirsi', 'applied');
    // An unknown learner is left out of the list, so out of the count too.
    action.run('a4', 'someone', 'needs_review');

    const attempt = db.prepare(`INSERT INTO attempts (createdAt, category, difficulty, questionCount, score, elapsedSeconds, questions, learner, protocolVersion, rewardSettlementStatus, completionDate)
      VALUES ('2026-12-01T10:00:00.000Z', 'Matemaatika', 'Tavaline', 10, 9, 60, '[]', ?, ?, ?, '2026-12-01')`);
    attempt.run('kiur', 2, 'withheld');
    attempt.run('kirsi', 2, 'needs_review');
    attempt.run('kiur', 2, 'eligible');
    attempt.run('kiur', 1, 'withheld');

    expect(countOfflineTaskReviews()).toBe(listOfflineTaskReviews().length);
    expect(countOfflineTaskReviews()).toBe(2);
    expect(countHeldRewardAttempts()).toBe(listHeldRewardAttempts().length);
    expect(countHeldRewardAttempts()).toBe(2);
    expect(parentDecisionCount()).toBe(4);
  });
});
