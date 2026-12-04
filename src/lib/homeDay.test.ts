import { describe, expect, it } from 'vitest';
import { countsForToday, isRecapForYesterday } from '@/lib/homeDay';

// The /kiur and /kirsi documents are replayed from the service worker cache
// offline, possibly days after they were rendered (audit 4.12 #16).
describe('day-dependent home data from a cached document', () => {
  const counts = { 'kiur-pikkus': 2, 'kiur-kell': 1 };

  it('keeps "Täna tehtud" counts on the day they were rendered for', () => {
    expect(countsForToday(counts, '2026-12-04', '2026-12-04')).toBe(counts);
  });

  it('drops yesterday\'s counts when the cached page is opened the next day', () => {
    expect(countsForToday(counts, '2026-12-03', '2026-12-04')).toEqual({});
  });

  it('opens the "Eile" recap only when it is about yesterday', () => {
    expect(isRecapForYesterday('2026-12-03', '2026-12-04')).toBe(true);
    // Rendered on 4.12 (recap of 3.12), opened offline on 5.12.
    expect(isRecapForYesterday('2026-12-03', '2026-12-05')).toBe(false);
  });

  it('judges the day by the Tallinn calendar across a month end', () => {
    expect(isRecapForYesterday('2026-11-30', '2026-12-01')).toBe(true);
  });
});
