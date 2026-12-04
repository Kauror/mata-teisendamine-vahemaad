import { describe, expect, it } from 'vitest';
import { formatStars } from '@/lib/formatStars';
import { starsTooltip } from '@/lib/metricTooltips';
import { lastActivityFallback, metricLabel, metricText } from '@/lib/metricDisplay';

// Audit 4.12 #20: an unknown number must not read as a real zero.
describe('metric display', () => {
  it('shows a dash, not 0, for a number that is not known yet', () => {
    expect(metricText(null, formatStars)).toBe('–');
    expect(metricText(undefined)).toBe('–');
    expect(metricText(Number.NaN)).toBe('–');
  });

  it('shows a known number, a real zero included', () => {
    expect(metricText(0)).toBe('0');
    expect(metricText(12.5, formatStars)).toBe(formatStars(12.5));
  });

  it('explains an unknown number in its tooltip', () => {
    expect(metricLabel(null, starsTooltip, 'loading')).toBe('Laadin…');
    expect(metricLabel(null, starsTooltip, 'unavailable')).toContain('ei saanud praegu laadida');
    expect(metricLabel(3, starsTooltip, 'loading')).toBe(starsTooltip(3));
  });

  it('does not say "laadin…" forever after a failed load', () => {
    expect(lastActivityFallback('loading')).toBe('laadin…');
    expect(lastActivityFallback('failed')).toBe('ei saanud laadida');
    expect(lastActivityFallback('ok')).toBe('pole veel harjutanud');
  });
});
