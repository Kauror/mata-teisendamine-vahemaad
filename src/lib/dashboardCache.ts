// The child's last dashboard answer (stars, streak, trophies, today's tasks),
// kept on the phone so the page can show it at once while the fresh answer is
// still on its way over a weak signal (speed audit 19.12). The page shows it
// greyed out and with the task buttons off until the server has answered: it
// may be old, and a task from yesterday must never be ticked.
//
// localStorage, not IndexedDB: it is one small JSON object per child and is
// read synchronously on the first render after mount.

export const DASHBOARD_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type Stored<T> = { savedAt: number; data: T };

export function dashboardCacheKey(learner: string) {
  return `child-dashboard-cache:${learner}`;
}

export function saveDashboardCache<T>(storage: Pick<Storage, 'setItem'> | null, learner: string, data: T, now = Date.now()) {
  if (!storage) return;
  try {
    storage.setItem(dashboardCacheKey(learner), JSON.stringify({ savedAt: now, data } satisfies Stored<T>));
  } catch {
    // Storage full or unavailable (private mode): the page simply waits for the network.
  }
}

// The stored answer for this child, or null when there is none, it is
// unreadable, belongs to another child, or is older than a week.
export function readDashboardCache<T extends { learner?: unknown }>(storage: Pick<Storage, 'getItem'> | null, learner: string, now = Date.now()): T | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(dashboardCacheKey(learner));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Stored<T>>;
    if (typeof parsed.savedAt !== 'number' || !parsed.data || typeof parsed.data !== 'object') return null;
    if (now - parsed.savedAt > DASHBOARD_CACHE_MAX_AGE_MS || parsed.savedAt > now + 60_000) return null;
    if (parsed.data.learner !== undefined && parsed.data.learner !== learner) return null;
    return parsed.data;
  } catch {
    return null;
  }
}
