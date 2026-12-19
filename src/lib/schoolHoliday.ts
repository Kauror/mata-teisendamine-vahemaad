import { addAppDays } from '@/lib/appDate';
import { formatDayMonth, isSchoolDate, SCHOOL_HOLIDAYS } from '@/lib/schoolTimetable';

// Holiday mode (KO, 19.12): the school breaks from SCHOOL_HOLIDAYS get a name
// and an emoji, the morning recap stays quiet after a day off, the 17:00
// reminder speaks in a holiday voice and the sibling team goal pays double in
// a holiday week. Pure, so the child page and the server agree.

export type SchoolHoliday = {
  start: string;
  end: string;
  name: string;
  emoji: string;
  // "21.12–3.1", for the cards.
  range: string;
};

// Estonian names of the breaks, by the month the break starts in.
function holidayName(start: string): { name: string; emoji: string } {
  const month = Number(start.slice(5, 7));
  if (month === 12) return { name: 'Jõuluvaheaeg', emoji: '🎄' };
  if (month === 1 || month === 2 || month === 3) return { name: 'Talvevaheaeg', emoji: '❄️' };
  if (month === 4 || month === 5) return { name: 'Kevadvaheaeg', emoji: '🌷' };
  if (month >= 6 && month <= 8) return { name: 'Suvevaheaeg', emoji: '☀️' };
  return { name: 'Sügisvaheaeg', emoji: '🍂' };
}

function describe([start, end]: readonly [string, string]): SchoolHoliday {
  return { start, end, ...holidayName(start), range: `${formatDayMonth(start)}–${formatDayMonth(end)}` };
}

// The school break `date` falls in, or null on an ordinary day.
export function schoolHolidayOn(date: string, holidays = SCHOOL_HOLIDAYS): SchoolHoliday | null {
  const found = holidays.find(([start, end]) => date >= start && date <= end);
  return found ? describe(found) : null;
}

// The break that touches the Monday–Sunday week starting `weekStart`, if any.
export function schoolHolidayInWeek(weekStart: string, holidays = SCHOOL_HOLIDAYS): SchoolHoliday | null {
  const weekEnd = addAppDays(weekStart, 6);
  const found = holidays.find(([start, end]) => start <= weekEnd && end >= weekStart);
  return found ? describe(found) : null;
}

// A day off: a weekend, a public holiday or a school break. Not having
// practised on such a day is nothing to be sad about the next morning.
export function isDayOff(date: string): boolean {
  return !isSchoolDate(date);
}
