import { isoToAppDate, previousAppDate, todayDateString } from '@/lib/appDate';

export type HistoryPage<T> = { items: T[]; nextCursor: string | null };

export async function fetchHistoryPage<T>(parameters: URLSearchParams | string = ''): Promise<HistoryPage<T>> {
  const query = typeof parameters === 'string' ? parameters : parameters.toString();
  const response = await fetch(`/api/history${query ? `?${query}` : ''}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('history-load-failed');
  return response.json() as Promise<HistoryPage<T>>;
}

// Audit 4.12 #27: the history page used to download every page of three whole
// timelines (tasks, store, learning activity) for both children on every visit.
// Now every timeline is read newest first only down to a start date (the
// window: this month, and yesterday on the 1st), and "Laadi varasemad kirjed"
// moves the start back to the first day of the next older month that has rows.
// Every month shown is then complete in every timeline, so the day and month
// star totals summed on the page stay exact without reading older rows.

// A paged newest-first timeline as far as it has been read. `complete` means
// the server said there are no older rows.
export type Timeline<T> = { rows: T[]; cursor: string | null; complete: boolean };

export function emptyTimeline<T>(): Timeline<T> {
  return { rows: [], cursor: null, complete: false };
}

export const TIMELINE_PAGE_SIZE = 100;

// The app-time calendar date 'YYYY-MM-DD' of a timestamp.
export function appDateOf(iso: string) {
  return isoToAppDate(iso) ?? iso.slice(0, 10);
}

// The first window: the current month, reaching back to yesterday on the 1st
// (the page shows "Eile" with today's month).
export function initialWindowStart(today = todayDateString()) {
  const monthStart = `${today.slice(0, 8)}01`;
  const yesterday = previousAppDate(today);
  return yesterday < monthStart ? yesterday : monthStart;
}

// Read older pages until every row from `windowStart` on is in, i.e. until
// the oldest row read is from an earlier day or the timeline ends.
export async function extendTimeline<T>(
  timeline: Timeline<T>,
  windowStart: string,
  dateOf: (row: T) => string,
  loadPage: (cursor: string | null) => Promise<HistoryPage<T>>,
  maxPages = 100
): Promise<Timeline<T>> {
  let { rows, cursor, complete } = timeline;
  for (let page = 0; page < maxPages && !complete; page++) {
    const oldest = rows.at(-1);
    if (oldest && appDateOf(dateOf(oldest)) < windowStart) break;
    const body = await loadPage(cursor);
    rows = [...rows, ...body.items];
    cursor = body.nextCursor;
    complete = !body.nextCursor || body.items.length === 0;
  }
  return { rows, cursor, complete };
}

// Where "Laadi varasemad kirjed" reaches back to: the first day of the newest
// month that has a row already read but not shown yet (every timeline that is
// not complete holds one), or null when nothing older has been read.
export function nextWindowStart(windowStart: string, dates: Iterable<string>) {
  let newest: string | null = null;
  for (const iso of dates) {
    const date = appDateOf(iso);
    if (date < windowStart && (newest === null || date > newest)) newest = date;
  }
  return newest === null ? null : `${newest.slice(0, 8)}01`;
}

// One page of a newest-first timeline (/api/task-history, /api/store/history,
// /api/learning-activity).
export async function fetchTimelinePage<T>(path: string, cursor: string | null, pageSize = TIMELINE_PAGE_SIZE): Promise<HistoryPage<T>> {
  const parameters = new URLSearchParams({ limit: String(pageSize) });
  if (cursor) parameters.set('cursor', cursor);
  const response = await fetch(`${path}?${parameters.toString()}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('timeline-load-failed');
  return response.json() as Promise<HistoryPage<T>>;
}

export async function fetchAllFilteredHistory<T>(filters: Record<string, string>) {
  const rows: T[] = [];
  let cursor: string | null = null;
  do {
    const parameters = new URLSearchParams({ ...filters, limit: '100' });
    if (cursor) parameters.set('cursor', cursor);
    const page = await fetchHistoryPage<T>(parameters);
    rows.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}
