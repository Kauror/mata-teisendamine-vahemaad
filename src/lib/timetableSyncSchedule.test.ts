import { describe, expect, it } from 'vitest';
import { activeWindow, afterCheck, resumeDates, syncDecision } from '@/lib/timetableSyncSchedule';

const holidays = [['2026-12-21', '2027-01-03'], ['2027-02-22', '2027-02-28']] as const;
const at = (iso: string) => new Date(iso);
const hours = (n: number) => n * 60 * 60 * 1000;

describe('the timetable check schedule', () => {
  it('opens a window from three days before school restarts to two weeks after', () => {
    expect(resumeDates(holidays)).toEqual(['2027-01-04', '2027-03-01']);
    expect(activeWindow('2026-12-31', holidays)).toBeNull();
    expect(activeWindow('2027-01-01', holidays)).toBe('2027-01-04');
    expect(activeWindow('2027-01-18', holidays)).toBe('2027-01-04');
    expect(activeWindow('2027-01-19', holidays)).toBeNull();
    expect(activeWindow('2027-02-26', holidays)).toBe('2027-03-01');
  });

  it('checks weekly outside a window and on the first run', () => {
    expect(syncDecision({}, '2026-12-01', Date.now(), holidays)).toEqual({ due: true, mode: 'weekly', window: null });
    const state = { lastCheckAt: '2026-12-01T10:00:00Z' };
    expect(syncDecision(state, '2026-12-07', at('2026-12-07T10:00:00Z').getTime(), holidays).due).toBe(false);
    expect(syncDecision(state, '2026-12-08', at('2026-12-08T09:00:00Z').getTime(), holidays).due).toBe(true);
  });

  it('checks daily in a window until EduPage changes, then weekly again', () => {
    let state = afterCheck({}, '2026-12-28', at('2026-12-28T10:00:00Z'), 'old', holidays);
    expect(state.window).toBeUndefined();

    // 1 Jan: the window opens; a day later it is due again.
    const jan1 = at('2027-01-01T10:00:00Z');
    expect(syncDecision(state, '2027-01-01', jan1.getTime(), holidays)).toMatchObject({ due: true, mode: 'daily' });
    state = afterCheck(state, '2027-01-01', jan1, 'old', holidays);
    expect(state.window).toEqual({ resume: '2027-01-04', baseHash: 'old', found: false });
    expect(syncDecision(state, '2027-01-02', jan1.getTime() + hours(23), holidays).due).toBe(true);

    // A failed check keeps the window open.
    state = afterCheck(state, '2027-01-02', at('2027-01-02T10:00:00Z'), null, holidays);
    expect(state.window?.found).toBe(false);

    // 3 Jan: the new timetable is out; back to weekly.
    const jan3 = at('2027-01-03T10:00:00Z');
    state = afterCheck(state, '2027-01-03', jan3, 'new', holidays);
    expect(state.window).toEqual({ resume: '2027-01-04', baseHash: 'old', found: true });
    expect(state.lastHash).toBe('new');
    expect(syncDecision(state, '2027-01-04', jan3.getTime() + hours(24), holidays)).toMatchObject({ due: false, mode: 'weekly' });
    expect(syncDecision(state, '2027-01-10', jan3.getTime() + hours(7 * 24), holidays).due).toBe(true);
  });

  it('watches the next holiday afresh', () => {
    const state = { lastCheckAt: '2027-02-20T10:00:00Z', lastHash: 'new', window: { resume: '2027-01-04', baseHash: 'old', found: true } };
    expect(syncDecision(state, '2027-02-26', at('2027-02-26T10:00:00Z').getTime(), holidays)).toMatchObject({ due: true, mode: 'daily', window: '2027-03-01' });
    expect(afterCheck(state, '2027-02-26', at('2027-02-26T10:00:00Z'), 'new', holidays).window)
      .toEqual({ resume: '2027-03-01', baseHash: 'new', found: false });
  });
});
