import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { applySyncEnvelope, pruneLocalRetention } from '@/lib/offline/syncApply';
import { closeOfflineDbForTests, OFFLINE_DB_NAME, offlineDb } from '@/lib/offline/db';
import type { ConfirmedAttempt, LocalTaskAction } from '@/lib/offline/records';

// Audit 4.12 P3: the retention cleanup ran inside every sync apply's 12-store
// write transaction and walked up to 2,000 history rows each time. It now runs
// at most once a day, in its own transaction over the stores it prunes.

async function resetDatabase() {
  await closeOfflineDbForTests();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(OFFLINE_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

afterEach(resetDatabase);

const NOW = Date.parse('2026-12-04T10:00:00.000Z');
const DAY = 86_400_000;

function historyRow(id: number, daysAgo: number): ConfirmedAttempt {
  const at = new Date(NOW - daysAgo * DAY).toISOString();
  return { id, createdAt: at, completedAt: at } as unknown as ConfirmedAttempt;
}

function taskAction(id: string, status: LocalTaskAction['status'], resolvedDaysAgo: number): LocalTaskAction {
  return { clientActionId: id, status, createdLocallyAt: new Date(NOW - 200 * DAY).toISOString(), resolvedAt: new Date(NOW - resolvedDaysAgo * DAY).toISOString() } as unknown as LocalTaskAction;
}

async function seed(oldHistory: number) {
  const db = await offlineDb();
  for (let id = 1; id <= oldHistory; id++) await db.put('history', historyRow(id, 400));
  await db.put('history', historyRow(10_000, 3));
  await db.put('taskActions', taskAction('old-applied', 'applied', 100));
  await db.put('taskActions', taskAction('old-review', 'needs_review', 100));
  await db.put('taskActions', taskAction('new-applied', 'applied', 10));
}

async function ids(store: 'history' | 'taskActions') {
  const db = await offlineDb();
  return (await db.getAllKeys(store)).map(String).sort();
}

describe('local retention (audit 4.12 P3)', () => {
  it('prunes old rows once a day, in its own transaction', async () => {
    await seed(3);
    const first = await pruneLocalRetention(NOW);
    expect(first).toMatchObject({ ran: true, deleted: 4 });
    expect(await ids('history')).toEqual(['10000']);
    // A resolved task action older than 90 days goes; one still waiting for review stays.
    expect(await ids('taskActions')).toEqual(['new-applied', 'old-review']);

    // The same day: nothing is walked again, even with new old rows.
    const db = await offlineDb();
    await db.put('history', historyRow(20, 400));
    expect(await pruneLocalRetention(NOW + 3_600_000)).toMatchObject({ ran: false, deleted: 0 });
    expect(await ids('history')).toEqual(['10000', '20']);

    // A day later it runs again.
    expect(await pruneLocalRetention(NOW + DAY)).toMatchObject({ ran: true, deleted: 1 });
    expect(await ids('history')).toEqual(['10000']);
  });

  it('keeps going on the next sync when a run reaches the delete cap', async () => {
    await seed(150);
    expect((await pruneLocalRetention(NOW)).deleted).toBe(100);
    const second = await pruneLocalRetention(NOW + 1_000);
    expect(second).toMatchObject({ ran: true, deleted: 51 });
    expect(await ids('history')).toEqual(['10000']);
    expect(await pruneLocalRetention(NOW + 2_000)).toMatchObject({ ran: false });
  });

  it('runs after a sync apply and bumps the data revision when it deleted rows', async () => {
    await seed(2);
    const before = await (await offlineDb()).get('meta', 'dataRevision');
    const result = await applySyncEnvelope({ serverTime: new Date().toISOString(), pull: { attempts: [], tombstones: [], taskChanges: [], remediationChanges: [] } });
    expect(result.changed).toBe(true);
    expect(result.dataRevision).toBe((Number(before?.value) || 0) + 1);
    // The seeded old rows (400 days before 4.12.2026) are gone.
    expect((await ids('history')).includes('1')).toBe(false);
    // A second apply the same day does not prune again.
    const again = await applySyncEnvelope({ serverTime: new Date().toISOString(), pull: { attempts: [], tombstones: [], taskChanges: [], remediationChanges: [] } });
    expect(again.changed).toBe(false);
  });
});
