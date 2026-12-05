import { addAppDays } from '@/lib/appDate';
import { SCHOOL_HOLIDAYS } from '@/lib/schoolTimetable';

// When the server asks EduPage for the timetable again. A new timetable is
// usually published at the end of a school holiday, so from a few days before
// school starts again it checks every day until the timetable changes; the rest
// of the time, once a week. Pure: the runner (lib/server/timetableSync.ts)
// keeps the state in a file and does the fetching.

// Start checking daily this many days before school starts again.
export const DAYS_BEFORE_RESUME = 3;
// Stop checking daily this long after school starts, even if nothing changed:
// the school may simply keep the old timetable.
export const DAYS_AFTER_RESUME = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
// A little under a day/week, so a check that ran a bit late does not slip the
// next one by an hour every time.
const DAILY_MS = DAY_MS - 2 * 60 * 60 * 1000;
const WEEKLY_MS = 7 * DAY_MS - 2 * 60 * 60 * 1000;

// The first school day after each holiday.
export function resumeDates(holidays: ReadonlyArray<readonly [string, string]> = SCHOOL_HOLIDAYS): string[] {
  return holidays.map(([, end]) => addAppDays(end, 1));
}

// The school-start date whose daily-check window holds `today`, or null.
export function activeWindow(today: string, holidays?: ReadonlyArray<readonly [string, string]>): string | null {
  return resumeDates(holidays).find((resume) => today >= addAppDays(resume, -DAYS_BEFORE_RESUME)
    && today <= addAppDays(resume, DAYS_AFTER_RESUME)) ?? null;
}

export type SyncScheduleState = {
  lastCheckAt?: string;
  // The timetable as last seen on EduPage (a hash of bells, classes, lessons).
  lastHash?: string;
  // The window being watched and the timetable as it was when it opened.
  window?: { resume: string; baseHash: string | null; found: boolean };
};

export type SyncDecision = { due: boolean; mode: 'daily' | 'weekly'; window: string | null };

export function syncDecision(state: SyncScheduleState, today: string, nowMs: number,
  holidays?: ReadonlyArray<readonly [string, string]>): SyncDecision {
  const window = activeWindow(today, holidays);
  const watching = window !== null && !(state.window?.resume === window && state.window.found);
  const mode = watching ? 'daily' : 'weekly';
  const last = state.lastCheckAt ? Date.parse(state.lastCheckAt) : Number.NaN;
  const due = !Number.isFinite(last) || nowMs - last >= (watching ? DAILY_MS : WEEKLY_MS);
  return { due, mode, window };
}

// The state after a check that saw `hash` (null: the check failed).
export function afterCheck(state: SyncScheduleState, today: string, now: Date, hash: string | null,
  holidays?: ReadonlyArray<readonly [string, string]>): SyncScheduleState {
  const window = activeWindow(today, holidays);
  const next: SyncScheduleState = { ...state, lastCheckAt: now.toISOString() };
  if (hash !== null) next.lastHash = hash;
  if (window === null) return next;
  const watched = state.window?.resume === window
    ? state.window
    : { resume: window, baseHash: state.lastHash ?? null, found: false };
  const found = watched.found || (hash !== null && watched.baseHash !== null && hash !== watched.baseHash);
  next.window = { ...watched, baseHash: watched.baseHash ?? hash, found };
  return next;
}
