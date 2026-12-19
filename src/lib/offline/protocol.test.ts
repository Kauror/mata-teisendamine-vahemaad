import { describe, expect, it } from 'vitest';
import { advertisedProtocolVersion, advertisedSupportedProtocolVersions } from '@/lib/offline/protocol';

describe('offline write protocol advertisement', () => {
  it('advertises only protocol v2', () => {
    expect(advertisedProtocolVersion()).toBe(2);
    expect(advertisedSupportedProtocolVersions()).toEqual([2]);
  });
});
