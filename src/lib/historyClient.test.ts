import { describe, expect, it, vi } from 'vitest';
import { emptyTimeline, extendTimeline, initialWindowStart, nextWindowStart, type HistoryPage } from '@/lib/historyClient';

type Row = { id: number; at: string };

// A newest-first server timeline with keyset pages, counting the requests.
function server(rows: Row[], pageSize: number) {
  const loadPage = vi.fn(async (cursor: string | null): Promise<HistoryPage<Row>> => {
    const from = cursor === null ? 0 : Number(cursor);
    const items = rows.slice(from, from + pageSize);
    return { items, nextCursor: from + pageSize < rows.length ? String(from + pageSize) : null };
  });
  return loadPage;
}

// Three rows a day, 12:00 UTC (14:00 in Tallinn), newest first, 1.10–4.12.
const ROWS: Row[] = [];
for (let day = new Date('2026-12-04T12:00:00Z'); day >= new Date('2026-10-01T00:00:00Z'); day.setUTCDate(day.getUTCDate() - 1)) {
  for (let i = 0; i < 3; i++) ROWS.push({ id: ROWS.length + 1, at: day.toISOString() });
}

describe('history paging (audit 4.12 #27)', () => {
  it('reads only down to the window, not the whole timeline', async () => {
    const loadPage = server(ROWS, 5);
    const timeline = await extendTimeline(emptyTimeline<Row>(), '2026-12-01', (row) => row.at, loadPage);
    // 12 rows from 1.–4.12 plus the page that reached November.
    expect(timeline.rows.filter((row) => row.at >= '2026-12-01')).toHaveLength(12);
    expect(timeline.rows.at(-1)!.at < '2026-12-01').toBe(true);
    expect(loadPage).toHaveBeenCalledTimes(3);
    expect(timeline.complete).toBe(false);
  });

  it('widens to a whole earlier month, so its totals are complete', async () => {
    const loadPage = server(ROWS, 7);
    const first = await extendTimeline(emptyTimeline<Row>(), '2026-12-01', (row) => row.at, loadPage);
    const next = nextWindowStart('2026-12-01', first.rows.map((row) => row.at));
    expect(next).toBe('2026-11-01');
    const wider = await extendTimeline(first, next!, (row) => row.at, loadPage);
    expect(wider.rows.filter((row) => row.at.startsWith('2026-11'))).toHaveLength(90);
    expect(wider.rows.slice(0, first.rows.length)).toEqual(first.rows);
    expect(new Set(wider.rows.map((row) => row.id)).size).toBe(wider.rows.length);
  });

  it('skips empty months when reaching back', () => {
    expect(nextWindowStart('2026-12-01', ['2026-12-03T10:00:00Z', '2026-08-20T10:00:00Z', '2026-07-01T10:00:00Z'])).toBe('2026-08-01');
    expect(nextWindowStart('2026-12-01', ['2026-12-03T10:00:00Z'])).toBeNull();
  });

  it('stops at the end of a short timeline', async () => {
    const loadPage = server(ROWS.slice(0, 4), 10);
    const timeline = await extendTimeline(emptyTimeline<Row>(), '2026-12-01', (row) => row.at, loadPage);
    expect(timeline).toMatchObject({ complete: true });
    expect(timeline.rows).toHaveLength(4);
    await extendTimeline(timeline, '2026-01-01', (row) => row.at, loadPage);
    expect(loadPage).toHaveBeenCalledTimes(1);
  });

  it('starts at the month, or at yesterday on the 1st (the page shows "Eile")', () => {
    expect(initialWindowStart('2026-12-04')).toBe('2026-12-01');
    expect(initialWindowStart('2026-12-01')).toBe('2026-11-30');
    expect(initialWindowStart('2027-01-01')).toBe('2026-12-31');
  });

  it('uses the app (Tallinn) date: 23:30 UTC on 30.11 is already 1.12', () => {
    expect(nextWindowStart('2026-12-01', ['2026-11-30T23:30:00Z'])).toBeNull();
  });
});
