import { describe, expect, it } from 'vitest';
import { calendarDateEt, localDateEt } from '@/lib/formatDate';

describe('formatDate', () => {
  it('writes a calendar date day first', () => {
    expect(calendarDateEt('2026-12-10')).toBe('10.12.2026');
    expect(calendarDateEt('2026-01-05')).toBe(['2026', '01', '05'].reverse().join('.'));
  });

  it('formats a timestamp as the old per-component helpers did', () => {
    const iso = '2026-12-10T12:00:00.000Z';
    expect(localDateEt(iso)).toBe(new Date(iso).toLocaleDateString('et-EE', { day: 'numeric', month: 'numeric', year: 'numeric' }));
    expect(localDateEt(iso, 'dayMonth')).toBe(new Date(iso).toLocaleDateString('et-EE', { day: 'numeric', month: 'long' }));
  });
});
