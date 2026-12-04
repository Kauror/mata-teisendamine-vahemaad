import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import db from '@/lib/db';
import { attemptRowShape } from '@/lib/server/attempts/attemptRowShape.testutil';
import { updateChildLearningExerciseStatus } from '@/lib/learningExercises';
import { insertAttempt } from '@/lib/offline/server/insertAttempt';
import { cid, FIXTURE_DEVICE_ID, FIXTURE_EXERCISE as EXERCISE, resetAttemptData as resetData, serveGrant, v2Attempt } from '@/lib/offline/server/v2AttemptFixture';
import { getBalance } from '@/lib/tasks';
import { getLearningPointSettings, updateLearningPointSettings } from '@/lib/learningPoints';
import { runSyncPullV2 } from '@/lib/offline/server/syncService';
import { approveHeldRewardAttempt, declineHeldRewardAttempt, listHeldRewardAttempts } from '@/lib/server/rewards/projection';

// insertAttempt only ever writes protocol-v2 attempts (its one production
// caller is the v2 sync push), so every case here is a real v2 submission.

beforeAll(() => {
  process.env.OFFLINE_PROTOCOL_V2_ENABLED = '1';
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  resetData();
  updateChildLearningExerciseStatus(EXERCISE, 'kiur', 'permanent');
});

describe('insertAttempt', () => {
  it('is idempotent on clientAttemptId (retry returns the original, no duplicate)', () => {
    const payload = v2Attempt(serveGrant(), 'idem-1', '2026-07-14T09:00:00.000Z');
    const first = insertAttempt(payload);
    expect(first.status).toBe('created');

    const balanceAfterFirst = getBalance('kiur');
    expect(balanceAfterFirst).toBeGreaterThan(0);
    const retry = insertAttempt(payload);
    expect(retry.status).toBe('duplicate');
    expect(retry.serverAttemptId).toBe(first.serverAttemptId);

    const rows = db.prepare('SELECT COUNT(*) AS c FROM attempts WHERE clientAttemptId = ?').get(cid('idem-1')) as { c: number };
    expect(rows.c).toBe(1);
    // Duplicate retry must not award again.
    expect(getBalance('kiur')).toBe(balanceAfterFirst);
  });

  it('stores the synced attempt row exactly as pinned', () => {
    const first = insertAttempt(v2Attempt(serveGrant(), 'pin-1', '2026-07-14T09:00:00.000Z'));
    expect(attemptRowShape({ id: first.serverAttemptId! })).toMatchSnapshot();
  });

  it('holds a reused clientAttemptId with different data for review', () => {
    const served = serveGrant();
    const first = insertAttempt(v2Attempt(served, 'conflict-1', '2026-07-14T09:00:00.000Z', 14));
    const changed = insertAttempt(v2Attempt(served, 'conflict-1', '2026-07-14T09:00:00.000Z', 10));
    expect(changed).toMatchObject({ status: 'needs_review', serverAttemptId: first.serverAttemptId, reasonCode: 'attempt_id_conflict' });
  });

  it('produces the same final balance regardless of sync order (same day)', () => {
    // Two distinct same-day attempts on the same exercise: decay applies, but
    // the total must be order-independent.
    let served = serveGrant();
    insertAttempt(v2Attempt(served, 'order-a', '2026-07-14T08:00:00.000Z'));
    insertAttempt(v2Attempt(served, 'order-b', '2026-07-14T10:00:00.000Z'));
    const forward = getBalance('kiur');

    // Wipe and replay in the opposite order.
    resetData();
    served = serveGrant();
    insertAttempt(v2Attempt(served, 'order-b', '2026-07-14T10:00:00.000Z'));
    insertAttempt(v2Attempt(served, 'order-a', '2026-07-14T08:00:00.000Z'));
    const reverse = getBalance('kiur');

    expect(reverse).toBe(forward);
    expect(forward).toBeGreaterThan(0);
  });

  it('keeps an attempt whose exercise the catalogue version no longer permits, without a reward', () => {
    // Captured while the exercise is active: accepted against that version.
    const before = serveGrant();
    expect(insertAttempt(v2Attempt(before, 'review-1', '2026-07-14T09:00:00.000Z')).status).toBe('created');

    // The parent hides it; a version served afterwards does not permit it.
    updateChildLearningExerciseStatus(EXERCISE, 'kiur', 'hidden');
    const after = serveGrant();
    expect(after.catalogue.version).not.toBe(before.catalogue.version);
    const balance = getBalance('kiur');
    const reviewed = insertAttempt(v2Attempt({ ...after, catalogue: { ...after.catalogue, entries: before.catalogue.entries } }, 'review-2', '2026-07-14T10:00:00.000Z'));
    expect(reviewed).toMatchObject({ status: 'needs_review', reasonCode: 'not_permitted' });
    const stored = db.prepare('SELECT rewardSettlementStatus, reviewReasonCode FROM attempts WHERE clientAttemptId = ?').get(cid('review-2'));
    expect(stored).toEqual({ rewardSettlementStatus: 'needs_review', reviewReasonCode: 'not_permitted' });
    expect(getBalance('kiur')).toBe(balance);
  });
});

// The runner stamps the reward policy when the exercise starts; a parent's
// settings edit plus a background pull mid-run refreshes the device's grant.
describe('a reward policy edit during a run', () => {
  it('keeps the finished attempt and holds it for the parent instead of rejecting it', () => {
    const served = serveGrant();
    const original = getLearningPointSettings();
    try {
      updateLearningPointSettings({ ...original, dailyCap: original.dailyCap + 2 });
      // The device syncs (pull) while the exercise is still open.
      runSyncPullV2({
        protocolVersion: 2,
        phase: 'pull',
        device: { deviceId: FIXTURE_DEVICE_ID, appVersion: 'insert-attempt-test', timeZone: 'Europe/Tallinn', clientNow: new Date().toISOString() },
        cursor: { lastServerAttemptId: 0, lastTombstoneId: 0, lastTaskChangeId: 0, lastRemediationChangeId: 0, lastAttemptChangeId: 0, historyEpoch: 0, catalogueVersions: { kiur: served.catalogue.version } },
        knownCatalogues: { kiur: { catalogueVersion: served.catalogue.version, validUntil: served.grant.validUntil } }
      });

      const payload = v2Attempt(served, 'policy-mid-run', '2026-07-14T11:59:00.000Z');
      const result = insertAttempt(payload);
      expect(result).toMatchObject({ status: 'needs_review', reasonCode: 'reward_policy_changed' });
      const stored = db.prepare('SELECT id, rewardSettlementStatus, rewardPolicyVersion FROM attempts WHERE clientAttemptId = ?').get(cid('policy-mid-run')) as { id: number; rewardSettlementStatus: string; rewardPolicyVersion: string };
      expect(stored.rewardSettlementStatus).toBe('needs_review');
      expect(stored.rewardPolicyVersion).toBe(served.grant.rewardPolicyVersion);
      expect(getBalance('kiur')).toBe(0);

      // A retry is a duplicate; the parent's approval settles it under the
      // policy the child started with.
      expect(insertAttempt(payload).status).toBe('duplicate');
      approveHeldRewardAttempt(stored.id);
      expect(getBalance('kiur')).toBe(1);

      // Any other metadata drift is still refused.
      const forged = { ...v2Attempt(served, 'policy-forged', '2026-07-14T11:59:30.000Z'), rewardPolicyVersion: 'rp2-not-a-real-policy' };
      expect(insertAttempt(forged)).toMatchObject({ status: 'rejected', reasonCode: 'metadata_mismatch' });
    } finally {
      updateLearningPointSettings(original);
    }
  });
});

// A phone set back a few days while offline dates its work to those days. The
// attempt is kept, but its stars wait for the parent like a late task tick.
describe('an attempt dated to an earlier day than its arrival', () => {
  it('is stored but held for the parent as late_completion', () => {
    const served = serveGrant();
    const result = insertAttempt(v2Attempt(served, 'backdated-1', '2026-07-12T09:00:00.000Z', 15));
    expect(result).toMatchObject({ status: 'needs_review', reasonCode: 'late_completion' });
    const stored = db.prepare('SELECT id, rewardSettlementStatus, reviewReasonCode FROM attempts WHERE clientAttemptId = ?').get(cid('backdated-1')) as { id: number; rewardSettlementStatus: string; reviewReasonCode: string };
    expect(stored).toMatchObject({ rewardSettlementStatus: 'needs_review', reviewReasonCode: 'late_completion' });
    expect(getBalance('kiur')).toBe(0);
    approveHeldRewardAttempt(stored.id);
    expect(getBalance('kiur')).toBe(1);
  });

  it('can be declined: no stars, off the review list, devices told to refresh', () => {
    const served = serveGrant();
    insertAttempt(v2Attempt(served, 'backdated-2', '2026-07-12T09:00:00.000Z', 15));
    const { id } = db.prepare('SELECT id FROM attempts WHERE clientAttemptId = ?').get(cid('backdated-2')) as { id: number };
    expect(listHeldRewardAttempts().map((item) => item.id)).toContain(id);
    const changesBefore = (db.prepare("SELECT COUNT(*) AS n FROM server_change_log WHERE stream = 'attemptChanges'").get() as { n: number }).n;

    expect(declineHeldRewardAttempt(id)).toBe(true);

    expect(db.prepare('SELECT rewardSettlementStatus FROM attempts WHERE id = ?').get(id)).toEqual({ rewardSettlementStatus: 'declined' });
    expect(listHeldRewardAttempts().map((item) => item.id)).not.toContain(id);
    expect(getBalance('kiur')).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM server_change_log WHERE stream = 'attemptChanges'").get() as { n: number }).n).toBe(changesBefore + 1);
    // A second decline is a no-op.
    expect(declineHeldRewardAttempt(id)).toBe(false);
  });

  it('cannot decline an attempt that already paid out', () => {
    const served = serveGrant();
    insertAttempt(v2Attempt(served, 'paid-1', '2026-07-14T09:00:00.000Z', 15));
    const { id } = db.prepare('SELECT id FROM attempts WHERE clientAttemptId = ?').get(cid('paid-1')) as { id: number };
    expect(getBalance('kiur')).toBe(1);
    expect(declineHeldRewardAttempt(id)).toBe(false);
    expect(db.prepare('SELECT rewardSettlementStatus FROM attempts WHERE id = ?').get(id)).toEqual({ rewardSettlementStatus: 'eligible' });
    expect(getBalance('kiur')).toBe(1);
  });
});

// A perfect 15-question maths session cannot be done in a few seconds. Such an
// attempt is kept but its stars wait for the parent (B3).
describe('an implausibly fast attempt', () => {
  it('is stored but held for the parent as too_fast', () => {
    const served = serveGrant();
    const payload = { ...v2Attempt(served, 'too-fast-1', '2026-07-14T09:00:00.000Z', 15), elapsedSeconds: 3 };
    const result = insertAttempt(payload);
    expect(result).toMatchObject({ status: 'needs_review', reasonCode: 'too_fast' });
    const stored = db.prepare('SELECT id, rewardSettlementStatus, reviewReasonCode FROM attempts WHERE clientAttemptId = ?').get(cid('too-fast-1')) as { id: number; rewardSettlementStatus: string; reviewReasonCode: string };
    expect(stored).toMatchObject({ rewardSettlementStatus: 'needs_review', reviewReasonCode: 'too_fast' });
    expect(getBalance('kiur')).toBe(0);
    approveHeldRewardAttempt(stored.id);
    expect(getBalance('kiur')).toBe(1);
  });

  it('does not hold a fast but humanly possible session', () => {
    const served = serveGrant();
    // 15 questions in 23 s: about 1.5 s each.
    const payload = { ...v2Attempt(served, 'fast-ok-1', '2026-07-14T09:00:00.000Z', 15), elapsedSeconds: 23 };
    expect(insertAttempt(payload).status).toBe('created');
    expect(getBalance('kiur')).toBe(1);
  });

  it('does not hold a fast session that earns nothing', () => {
    const served = serveGrant();
    const payload = { ...v2Attempt(served, 'fast-wrong-1', '2026-07-14T09:00:00.000Z', 2), elapsedSeconds: 3 };
    expect(insertAttempt(payload).status).toBe('created');
  });
});
