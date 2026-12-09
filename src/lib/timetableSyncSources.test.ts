import { describe, expect, it } from 'vitest';
import { childSource } from '@/lib/timetableSyncSources';

// Code review 5.12: re-running the manual sync without --kirsi-skip brought
// the choir back, because the flags replaced what the checks remembered.
describe('childSource', () => {
  const remembered = { className: '1b', groups: ['1. rühm'], skip: ['Mudilaskoor'] };

  it('keeps the remembered skip list and groups when no flags are given', () => {
    expect(childSource('1b', [], [], false, remembered)).toEqual({ className: '1b', groups: ['1. rühm'], skip: ['Mudilaskoor'] });
    expect(childSource('1B', [], [], false, remembered).skip).toEqual(['Mudilaskoor']);
  });

  it('lets the flags replace them, and --skip-none clear the skip list', () => {
    expect(childSource('1b', ['2. rühm'], ['Kunst'], false, remembered)).toEqual({ className: '1b', groups: ['2. rühm'], skip: ['Kunst'] });
    expect(childSource('1b', [], [], true, remembered).skip).toEqual([]);
  });

  it('drops the groups but keeps the skip list for another class', () => {
    expect(childSource('2b', [], [], false, remembered)).toEqual({ className: '2b', groups: [], skip: ['Mudilaskoor'] });
  });

  it('starts empty with nothing remembered', () => {
    expect(childSource('4c', [], [], false, undefined)).toEqual({ className: '4c', groups: [], skip: [] });
  });
});
