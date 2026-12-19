import { describe, expect, it } from 'vitest';
import { DASHBOARD_CACHE_MAX_AGE_MS, dashboardCacheKey, readDashboardCache, saveDashboardCache } from './dashboardCache';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    values
  };
}

const NOW = Date.UTC(2026, 11, 19, 6, 0);
const dashboard = { learner: 'kiur', balance: 12.5, streak: 4, trophies: 1, tasks: [] };

describe('dashboard cache', () => {
  it('gives back what was saved for the same child', () => {
    const storage = memoryStorage();
    saveDashboardCache(storage, 'kiur', dashboard, NOW);
    expect(readDashboardCache(storage, 'kiur', NOW + 1000)).toEqual(dashboard);
  });

  it('keeps each child apart', () => {
    const storage = memoryStorage();
    saveDashboardCache(storage, 'kiur', dashboard, NOW);
    expect(readDashboardCache(storage, 'kirsi', NOW)).toBeNull();
    // A copy filed under the wrong child is never shown.
    storage.setItem(dashboardCacheKey('kirsi'), JSON.stringify({ savedAt: NOW, data: dashboard }));
    expect(readDashboardCache(storage, 'kirsi', NOW)).toBeNull();
  });

  it('forgets an answer older than a week, or one from the future', () => {
    const storage = memoryStorage();
    saveDashboardCache(storage, 'kiur', dashboard, NOW);
    expect(readDashboardCache(storage, 'kiur', NOW + DASHBOARD_CACHE_MAX_AGE_MS)).toEqual(dashboard);
    expect(readDashboardCache(storage, 'kiur', NOW + DASHBOARD_CACHE_MAX_AGE_MS + 1)).toBeNull();
    expect(readDashboardCache(storage, 'kiur', NOW - 5 * 60_000)).toBeNull();
  });

  it('survives broken or missing storage', () => {
    const storage = memoryStorage();
    storage.setItem(dashboardCacheKey('kiur'), '{not json');
    expect(readDashboardCache(storage, 'kiur', NOW)).toBeNull();
    expect(readDashboardCache(null, 'kiur', NOW)).toBeNull();
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
    expect(() => saveDashboardCache(throwing, 'kiur', dashboard, NOW)).not.toThrow();
    expect(readDashboardCache(throwing, 'kiur', NOW)).toBeNull();
  });
});
