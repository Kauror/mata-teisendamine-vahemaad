import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';

// A sync that never settles stands in for a weak connection: the reachability
// probe and push can take 30 s or more before they give up.
const syncNow = vi.fn((reason: string) => {
  void reason;
  return new Promise<never>(() => {});
});
vi.mock('@/lib/offline/syncEngine', () => ({ syncNow: (reason: string) => syncNow(reason) }));

const { completeTaskOffline } = await import('@/lib/offline/api');
const { taskActionRepo } = await import('@/lib/offline/repositories');
const { closeOfflineDbForTests, OFFLINE_DB_NAME } = await import('@/lib/offline/db');

async function resetDatabase() {
  await closeOfflineDbForTests();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(OFFLINE_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

afterEach(async () => {
  syncNow.mockClear();
  await resetDatabase();
});

const input = {
  learner: 'kiur' as const,
  templateId: 7,
  templateVersion: 'v1',
  taskDate: '2026-12-04',
  snapshot: { title: 'Koristasin toa', points: 1, assignmentMode: 'shared', requiresApproval: false }
};

describe('completeTaskOffline does not wait for the sync (audit 4.12 #26)', () => {
  it('returns once the action is stored, with the sync still running', async () => {
    const outcome = await Promise.race([
      completeTaskOffline(input).then((result) => ({ result })),
      new Promise<'blocked'>((resolve) => setTimeout(() => resolve('blocked'), 1000))
    ]);

    expect(outcome).not.toBe('blocked');
    expect(outcome).toMatchObject({ result: { queued: true } });
    expect(syncNow).toHaveBeenCalledWith('task-complete');
    const stored = await taskActionRepo.all();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ templateId: 7, taskDate: '2026-12-04', status: 'pending' });
  });

  it('a failing background sync does not fail the completion', async () => {
    syncNow.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    await expect(completeTaskOffline(input)).resolves.toMatchObject({ queued: true });
  });
});
