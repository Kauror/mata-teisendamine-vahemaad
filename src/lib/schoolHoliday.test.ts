import { describe, expect, it } from 'vitest';
import { isDayOff, schoolHolidayInWeek, schoolHolidayOn } from '@/lib/schoolHoliday';

describe('school holidays', () => {
  it('names the break a date falls in', () => {
    expect(schoolHolidayOn('2026-12-21')).toMatchObject({ name: 'Jõuluvaheaeg', emoji: '🎄', range: '21.12–3.1' });
    expect(schoolHolidayOn('2027-01-03')?.name).toBe('Jõuluvaheaeg');
    expect(schoolHolidayOn('2027-02-24')?.name).toBe('Talvevaheaeg');
    expect(schoolHolidayOn('2027-04-12')?.name).toBe('Kevadvaheaeg');
    expect(schoolHolidayOn('2026-10-30')?.name).toBe('Sügisvaheaeg');
    expect(schoolHolidayOn('2027-07-01')?.name).toBe('Suvevaheaeg');
    expect(schoolHolidayOn('2026-12-18')).toBeNull();
    expect(schoolHolidayOn('2027-01-04')).toBeNull();
  });

  it('finds a break that touches a Monday–Sunday week', () => {
    expect(schoolHolidayInWeek('2026-12-14')).toBeNull();
    expect(schoolHolidayInWeek('2026-12-21')?.name).toBe('Jõuluvaheaeg');
    expect(schoolHolidayInWeek('2026-12-28')?.name).toBe('Jõuluvaheaeg');
    // 4.1 is a school day again, but the week before still ended in the break.
    expect(schoolHolidayInWeek('2027-01-04')).toBeNull();
  });

  it('treats weekends, public holidays and breaks as days off', () => {
    expect(isDayOff('2026-12-19')).toBe(true); // Saturday
    expect(isDayOff('2026-12-18')).toBe(false); // Friday, school
    expect(isDayOff('2026-12-22')).toBe(true); // in the break
    expect(isDayOff('2027-02-24')).toBe(true); // Independence Day
  });
});
