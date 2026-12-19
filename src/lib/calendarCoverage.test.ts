import { describe, expect, it } from 'vitest';
import { addAppDays } from '@/lib/appDate';
import { appClock, PUBLIC_HOLIDAYS, SCHOOL_HOLIDAYS } from '@/lib/schoolTimetable';

// Upkeep reminder: the school holidays and public holidays are typed in by
// hand, one school year at a time. This test uses the real current date, so it
// turns red about four months before the lists run out (early May for the
// summer holiday), long before holiday mode, the morning recap or the
// timetable sync start treating every day as a school day.

const DAYS_AHEAD = 120;

function lastDayCovered(holidays: ReadonlyArray<readonly [string, string]>, publicHolidays: ReadonlySet<string>) {
  const schoolEnd = holidays.reduce((latest, [, end]) => (end > latest ? end : latest), '');
  const publicEnd = [...publicHolidays].reduce((latest, date) => (date > latest ? date : latest), '');
  return { schoolEnd, publicEnd };
}

describe('holiday calendars cover the months ahead', () => {
  const today = appClock(new Date()).date;
  const needed = addAppDays(today, DAYS_AHEAD);
  const { schoolEnd, publicEnd } = lastDayCovered(SCHOOL_HOLIDAYS, PUBLIC_HOLIDAYS);

  it(`SCHOOL_HOLIDAYS reach at least ${DAYS_AHEAD} days ahead`, () => {
    expect(
      schoolEnd >= needed,
      `SCHOOL_HOLIDAYS in src/lib/schoolTimetable.ts end on ${schoolEnd}, but they must reach ${needed}. ` +
        `Add next school year's holidays (autumn, Christmas, winter, spring and summer breaks, inclusive ` +
        `start and end dates) to SCHOOL_HOLIDAYS in src/lib/schoolTimetable.ts.`
    ).toBe(true);
  });

  it(`PUBLIC_HOLIDAYS reach at least ${DAYS_AHEAD} days ahead`, () => {
    expect(
      publicEnd >= needed,
      `PUBLIC_HOLIDAYS in src/lib/schoolTimetable.ts end on ${publicEnd}, but they must reach ${needed}. ` +
        `Add the next calendar year's Estonian public holidays (including Good Friday, Easter Sunday and ` +
        `Pentecost, which move every year) to PUBLIC_HOLIDAYS in src/lib/schoolTimetable.ts.`
    ).toBe(true);
  });

  it('the check itself fails when the lists run out', () => {
    const { schoolEnd: shortEnd, publicEnd: shortPublic } = lastDayCovered([['2026-10-26', '2026-11-01']], new Set(['2026-12-24']));
    expect(shortEnd).toBe('2026-11-01');
    expect(shortPublic).toBe('2026-12-24');
    expect(shortEnd >= addAppDays('2026-12-19', DAYS_AHEAD)).toBe(false);
  });
});
