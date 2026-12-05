import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import example from '@/lib/schoolTimetable.example.json';
import { readSyncState, runScheduledTimetableSync, timetableSyncStateFile, writeSyncState } from '@/lib/server/timetableSync';

const tables = [
  { id: 'periods', data_rows: [{ id: '1', period: '1', starttime: '08:00', endtime: '08:45' }, { id: '2', period: '2', starttime: '08:55', endtime: '09:40' }] },
  { id: 'classes', data_rows: [{ id: 'c1', name: '1b' }, { id: 'c4', name: '4c' }] },
  { id: 'subjects', data_rows: [{ id: 's1', name: 'Matemaatika' }, { id: 's2', name: 'Eesti keel' }] },
  { id: 'lessons', data_rows: [{ id: 'l1', subjectid: 's1', classids: ['c1'] }, { id: 'l2', subjectid: 's2', classids: ['c4'] }] },
  { id: 'cards', data_rows: [{ id: 'k1', lessonid: 'l1', period: '1', days: '10000' }, { id: 'k2', lessonid: 'l2', period: '2', days: '01000' }] }
];

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-sync-'));
  file = path.join(dir, 'school-timetable.json');
  fs.writeFileSync(file, JSON.stringify(example));
  vi.stubEnv('SCHOOL_TIMETABLE_FILE', file);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('getTTViewerData')
    ? { r: { regular: { timetables: [{ tt_num: '7', datefrom: '2026-09-01', text: 'Sügis' }] } } }
    : { r: { dbiAccessorRes: { tables } } }))));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the scheduled timetable sync', () => {
  it('does nothing until a manual sync has named the classes', async () => {
    expect(await runScheduledTimetableSync(new Date('2026-12-04T10:00:00Z'), () => {})).toBe('not-configured');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('checks when due, writes the new lessons and keeps clubs, then waits a week', async () => {
    const stateFile = timetableSyncStateFile();
    expect(stateFile).toBe(path.join(dir, 'school-timetable.sync.json'));
    writeSyncState({ school: 'kristiine', children: { kiur: { className: '4c' }, kirsi: { className: '1b' } } });
    const lines: string[] = [];
    expect(await runScheduledTimetableSync(new Date('2026-12-04T10:00:00Z'), (line) => lines.push(line))).toBe('checked');
    expect(lines).toEqual(['School timetable sync (weekly): updated from EduPage.']);
    const written = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(written.children.kirsi.className).toBe('1B');
    expect(written.children.kirsi.days[0].lessons).toEqual(['Matemaatika']);
    expect(written.children.kirsi.days[0].clubs).toEqual(example.children.kirsi.days[0].clubs);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);
    expect(readSyncState(stateFile)).toMatchObject({ lastCheckAt: '2026-12-04T10:00:00.000Z', school: 'kristiine' });

    expect(await runScheduledTimetableSync(new Date('2026-12-05T10:00:00Z'), () => {})).toBe('not-due');
  });

  it('records a failure and tries again on the next due tick', async () => {
    writeSyncState({ school: 'kristiine', children: { kirsi: { className: '1b' } } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })));
    expect(await runScheduledTimetableSync(new Date('2027-01-02T10:00:00Z'), () => {})).toBe('failed');
    expect(readSyncState()).toMatchObject({ lastError: 'EduPage getTTViewerData: HTTP 503.', window: { resume: '2027-01-04', found: false } });
    expect(await runScheduledTimetableSync(new Date('2027-01-03T10:00:00Z'), () => {})).not.toBe('not-due');
  });
});
