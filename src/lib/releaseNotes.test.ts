import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { RELEASE_NOTES } from '@/content/releaseNotes';
import { groupReleaseNotes, releaseDateLabel } from './releaseNotes';
import { formatVersionDate } from '../../scripts/app-version.mjs';

const note = (version: string) => ({ version, changes: ['x'] });

describe('groupReleaseNotes', () => {
  const notes = [note('2026.12.15'), note('2026.12.04'), note('2026.11.20'), note('2026.11.05'), note('2026.10.23')];

  it('keeps this month one by one and folds each earlier month', () => {
    const grouped = groupReleaseNotes(notes, '2026-12-20');
    expect(grouped.recent.map((n) => n.version)).toEqual(['2026.12.15', '2026.12.04']);
    expect(grouped.months.map((m) => [m.label, m.notes.length])).toEqual([['november 2026', 2], ['oktoober 2026', 1]]);
  });

  it('folds last month once the new month starts, but keeps the newest release open', () => {
    const grouped = groupReleaseNotes(notes, '2027-01-02');
    expect(grouped.recent.map((n) => n.version)).toEqual(['2026.12.15']);
    expect(grouped.months.map((m) => m.key)).toEqual(['2026.12', '2026.11', '2026.10']);
    expect(grouped.months[0].notes.map((n) => n.version)).toEqual(['2026.12.04']);
  });

  it('labels a release by its date in Estonian', () => {
    expect(releaseDateLabel('2026.12.05')).toBe('5. detsember 2026');
  });
});

describe('RELEASE_NOTES', () => {
  it('is newest first, one entry per day, each with changes', () => {
    const versions = RELEASE_NOTES.map((n) => n.version);
    expect(versions).toEqual([...versions].sort().reverse());
    expect(new Set(versions).size).toBe(versions.length);
    for (const entry of RELEASE_NOTES) {
      expect(entry.version).toMatch(/^\d{4}\.\d{2}\.\d{2}$/);
      expect(entry.changes.length).toBeGreaterThan(0);
      for (const change of entry.changes) expect(change.trim().length).toBeGreaterThan(0);
    }
  });

  // Every release needs its changes list. The version is the date of the last
  // commit, so the newest real (non-merge) commit must have an entry on or
  // after its day. Skipped where there is no git history (the Docker build).
  it('has an entry for the newest change', () => {
    const result = spawnSync('git', ['log', '-1', '--no-merges', '--format=%cI'], { encoding: 'utf8' });
    const iso = result.status === 0 ? String(result.stdout).trim() : '';
    if (!iso) return;
    const version = formatVersionDate(iso);
    if (!version) return;
    expect(RELEASE_NOTES[0].version >= version, `Add the ${version} changes to src/content/releaseNotes.ts`).toBe(true);
  });
});
