import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { insertAttempt } from '@/lib/offline/server/insertAttempt';
import { runSyncPushV2 } from '@/lib/offline/server/syncService';
import { getHistoryEpoch, getTombstonePageAfter } from '@/lib/offline/server/tombstones';
import { cid, FIXTURE_EXERCISE, resetAttemptData, serveGrant, v2Attempt } from '@/lib/offline/server/v2AttemptFixture';
import { deleteAllHistory, deleteAttempt } from '@/lib/historyMaintenance';
import { updateChildLearningExerciseStatus } from '@/lib/learningExercises';
import { getBalance } from '@/lib/tasks';

beforeAll(() => {
  process.env.OFFLINE_PROTOCOL_V2_ENABLED = '1';
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  resetAttemptData();
  updateChildLearningExerciseStatus(FIXTURE_EXERCISE, 'kiur', 'permanent');
});

function offlineAttempt(label: string, completedAt: string) {
  return insertAttempt(v2Attempt(serveGrant(), label, completedAt));
}

describe('tombstones + history epoch', () => {
  it('deleting an attempt writes a tombstone and preserves the balance', () => {
    const created = offlineAttempt('t-1', '2026-07-14T09:00:00.000Z');
    const balanceBefore = getBalance('kiur');
    expect(balanceBefore).toBeGreaterThan(0);

    const removed = deleteAttempt(created.serverAttemptId!);
    expect(removed).toBe(1);

    // Stars earned are intentionally NOT reversed by deletion.
    expect(getBalance('kiur')).toBe(balanceBefore);

    const tombstones = getTombstonePageAfter(0).tombstones;
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0].serverAttemptId).toBe(created.serverAttemptId);
    expect(tombstones[0].clientAttemptId).toBe(cid('t-1'));
  });

  it('tells a device retrying an attempt the parent has since hidden', () => {
    // The first push was committed but its reply was lost; the parent then
    // hid the attempt. The retry must not leave the device waiting for ever.
    const payload = v2Attempt(serveGrant(), 't-hidden', '2026-07-14T09:00:00.000Z');
    const created = insertAttempt(payload);
    deleteAttempt(created.serverAttemptId!);
    const device = { deviceId: payload.deviceId as string, appVersion: 'test', timeZone: 'Europe/Tallinn', clientNow: '2026-07-14T12:00:00.000Z' };
    const response = runSyncPushV2({
      protocolVersion: 2, phase: 'push', pushKind: 'attempts', device,
      cursor: { lastServerAttemptId: 0, lastTombstoneId: 0, lastTaskChangeId: 0, lastRemediationChangeId: 0, lastAttemptChangeId: 0, historyEpoch: 0, catalogueVersions: {} },
      pending: { attempts: [payload] }
    } as unknown as Parameters<typeof runSyncPushV2>[0]);
    expect(response.attemptResults[0]).toMatchObject({ status: 'duplicate', serverAttemptId: created.serverAttemptId, reasonCode: 'attempt_hidden' });
    expect(response.attemptResults[0].canonicalAttempt).toBeUndefined();
  });

  it('serves tombstones incrementally by cursor', () => {
    const a = offlineAttempt('t-a', '2026-07-14T09:00:00.000Z');
    const b = offlineAttempt('t-b', '2026-07-14T10:00:00.000Z');
    deleteAttempt(a.serverAttemptId!);
    const first = getTombstonePageAfter(0).tombstones;
    expect(first).toHaveLength(1);
    deleteAttempt(b.serverAttemptId!);
    const afterCursor = getTombstonePageAfter(first[0].tombstoneId).tombstones;
    expect(afterCursor).toHaveLength(1);
    expect(afterCursor[0].clientAttemptId).toBe(cid('t-b'));
  });

  it('bumps the history epoch on delete-all', () => {
    offlineAttempt('t-x', '2026-07-14T09:00:00.000Z');
    const before = getHistoryEpoch();
    deleteAllHistory();
    expect(getHistoryEpoch()).toBe(before + 1);
  });
});
