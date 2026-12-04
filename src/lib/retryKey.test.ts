import { describe, expect, it } from 'vitest';
import { retryKeyFor } from '@/lib/retryKey';

describe('retryKeyFor (audit 4.12 #14)', () => {
  let next = 0;
  const create = () => `key-${++next}`;

  it('reuses the key for a retry of the same action', () => {
    const first = retryKeyFor(null, 'gift:kirsi:3', create);
    expect(retryKeyFor(first, 'gift:kirsi:3', create)).toBe(first);
  });

  it('starts a new key for a different action or after success', () => {
    const first = retryKeyFor(null, 'gift:kirsi:3', create);
    expect(retryKeyFor(first, 'gift:kirsi:4', create).key).not.toBe(first.key);
    // After a success the caller drops the key (null): the next gift is new.
    expect(retryKeyFor(null, 'gift:kirsi:3', create).key).not.toBe(first.key);
  });
});
