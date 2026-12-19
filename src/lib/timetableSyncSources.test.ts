import { describe, expect, it } from 'vitest';
import { childSource } from '@/lib/timetableSyncSources';

// Code review 5.12: re-running the manual sync without --kirsi-skip brought
// a skipped subject back, because the flags replaced what the checks remembered.
describe('childSource', () => {
  const remembered = { className: '2a', groups: ['1. rühm'], skip: ['Laulukoor'] };

  it('keeps the remembered skip list and groups when no flags are given', () => {
    expect(childSource('2a', [], [], false, remembered)).toEqual({ className: '2a', groups: ['1. rühm'], skip: ['Laulukoor'] });
    expect(childSource('2A', [], [], false, remembered).skip).toEqual(['Laulukoor']);
  });

  it('lets the flags replace them, and --skip-none clear the skip list', () => {
    expect(childSource('2a', ['2. rühm'], ['Kunst'], false, remembered)).toEqual({ className: '2a', groups: ['2. rühm'], skip: ['Kunst'] });
    expect(childSource('2a', [], [], true, remembered).skip).toEqual([]);
  });

  it('drops the groups but keeps the skip list for another class', () => {
    expect(childSource('3a', [], [], false, remembered)).toEqual({ className: '3a', groups: [], skip: ['Laulukoor'] });
  });

  it('starts empty with nothing remembered', () => {
    expect(childSource('5d', [], [], false, undefined)).toEqual({ className: '5d', groups: [], skip: [] });
  });
});
