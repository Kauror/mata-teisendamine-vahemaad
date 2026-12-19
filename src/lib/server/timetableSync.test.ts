import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import example from '@/lib/schoolTimetable.example.json';
import { edupageTables } from '@/lib/edupageTimetable';
import { applyEdupageTimetable, readSyncState, runScheduledTimetableSync, timetableSyncStateFile, timetableSyncStatus, writeSyncState } from '@/lib/server/timetableSync';

type Table = { id: string; data_rows: Array<Record<string, unknown>> };
const BELLS: Array<[string, string]> = [['08:00', '08:45'], ['08:55', '09:40'], ['09:50', '10:35'], ['10:45', '11:30'], ['11:40', '12:25'], ['12:35', '13:20']];
// A whole school week: 2a has four lessons a day, 5d five (the example file
// has 18 and 25 a week, so neither looks half-loaded).
const fullWeek = (kirsiDays = '11111', kiurDays = '11111', bells = BELLS): Table[] => [
  { id: 'periods', data_rows: bells.map(([start, end], index) => ({ id: String(index + 1), period: String(index + 1), starttime: start, endtime: end })) },
  { id: 'classes', data_rows: [{ id: 'c1', name: '2a' }, { id: 'c4', name: '5d' }] },
  { id: 'subjects', data_rows: [{ id: 's1', name: 'Matemaatika' }, { id: 's2', name: 'Eesti keel' }] },
  { id: 'lessons', data_rows: [{ id: 'l1', subjectid: 's1', classids: ['c1'], durationperiods: 4 }, { id: 'l2', subjectid: 's2', classids: ['c4'], durationperiods: 5 }] },
  { id: 'cards', data_rows: [{ id: 'k1', lessonid: 'l1', period: '1', days: kirsiDays }, { id: 'k2', lessonid: 'l2', period: '1', days: kiurDays }] }
];
let tables: Table[] = fullWeek();
const table = (id: string) => tables.find((entry) => entry.id === id)!;
const parsed = () => edupageTables({ r: { dbiAccessorRes: { tables } } });

let dir: string;
let file: string;

// The server's school config (made-up school and classes), next to the timetable.
const writeConfig = (children: Record<string, unknown>) =>
  fs.writeFileSync(path.join(dir, 'school.json'), JSON.stringify({ school: 'example-school', children }));

beforeEach(() => {
  tables = fullWeek();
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
  it('does nothing without the school config, even when a sync state names classes', async () => {
    writeSyncState({ school: 'example-school', children: { kirsi: { className: '2a' } } });
    expect(await runScheduledTimetableSync(new Date('2026-12-04T10:00:00Z'), () => {})).toBe('not-configured');
    expect(fetch).not.toHaveBeenCalled();
    expect(timetableSyncStatus()).toMatchObject({ configured: false, lastError: null });
  });

  it('stops on an invalid school config and shows why, without fetching', async () => {
    fs.writeFileSync(path.join(dir, 'school.json'), JSON.stringify({ school: 'example-school', children: { kirsi: { grade: 2, letter: 'a' } } }));
    const lines: string[] = [];
    expect(await runScheduledTimetableSync(new Date('2026-12-04T10:00:00Z'), (line) => lines.push(line))).toBe('failed');
    expect(fetch).not.toHaveBeenCalled();
    expect(lines[0]).toContain('children.kirsi.schoolYear');
    expect(timetableSyncStatus()).toMatchObject({ configured: true, lastError: expect.stringContaining('children.kirsi.schoolYear') });
  });

  it('asks for the next grade once the school year turns on 1 September', async () => {
    writeConfig({ kirsi: { grade: 2, letter: 'a', schoolYear: '2026/27' } });
    tables = fullWeek();
    table('classes').data_rows.push({ id: 'c3', name: '3a' });
    table('lessons').data_rows.push({ id: 'l3', subjectid: 's2', classids: ['c3'], durationperiods: 4 });
    table('cards').data_rows.push({ id: 'k3', lessonid: 'l3', period: '1', days: '11111' });
    const viewerYears: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
      if (url.includes('getTTViewerData')) viewerYears.push((JSON.parse(init.body) as { __args: unknown[] }).__args[1]);
      return new Response(JSON.stringify(url.includes('getTTViewerData')
        ? { r: { regular: { timetables: [{ tt_num: '7', datefrom: '2026-09-01' }] } } }
        : { r: { dbiAccessorRes: { tables } } }));
    }));
    expect(await runScheduledTimetableSync(new Date('2027-08-31T10:00:00Z'), () => {})).toBe('checked');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).children.kirsi.className).toBe('2A');
    expect(readSyncState().children?.kirsi?.className).toBe('2a');
    // Due again at once, whatever the schedule says (it is not what this tests).
    writeSyncState({ ...readSyncState(), lastCheckAt: undefined, window: undefined });
    expect(await runScheduledTimetableSync(new Date('2027-09-01T10:00:00Z'), () => {})).toBe('checked');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).children.kirsi.className).toBe('3A');
    expect(readSyncState().children?.kirsi?.className).toBe('3a');
    // EduPage's school year turns on the same day as the classes.
    expect(viewerYears).toEqual([2026, 2027]);
  });

  it('checks when due, writes the new lessons and keeps clubs, then waits a week', async () => {
    const stateFile = timetableSyncStateFile();
    expect(stateFile).toBe(path.join(dir, 'school-timetable.sync.json'));
    writeConfig({ kiur: { grade: 5, letter: 'd', schoolYear: '2026/27' }, kirsi: { grade: 2, letter: 'a', schoolYear: '2026/27' } });
    const lines: string[] = [];
    expect(await runScheduledTimetableSync(new Date('2026-12-04T10:00:00Z'), (line) => lines.push(line))).toBe('checked');
    expect(lines).toEqual(['School timetable sync (weekly): updated from EduPage.']);
    const written = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(written.children.kirsi.className).toBe('2A');
    expect(written.children.kirsi.days[0].lessons).toEqual(['Matemaatika', 'Matemaatika', 'Matemaatika', 'Matemaatika']);
    expect(written.children.kirsi.days[0].clubs).toEqual(example.children.kirsi.days[0].clubs);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);
    expect(readSyncState(stateFile)).toMatchObject({ lastCheckAt: '2026-12-04T10:00:00.000Z', school: 'example-school' });

    expect(await runScheduledTimetableSync(new Date('2026-12-05T10:00:00Z'), () => {})).toBe('not-due');
  });

  it('records a failure and tries again on the next due tick', async () => {
    writeConfig({ kirsi: { grade: 2, letter: 'a', schoolYear: '2026/27' } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })));
    expect(await runScheduledTimetableSync(new Date('2027-01-02T10:00:00Z'), () => {})).toBe('failed');
    expect(readSyncState()).toMatchObject({ lastError: 'EduPage getTTViewerData: HTTP 503.', window: { resume: '2027-01-04', found: false } });
    expect(await runScheduledTimetableSync(new Date('2027-01-03T10:00:00Z'), () => {})).not.toBe('not-due');
  });
});

describe('guards against an empty or half-filled EduPage answer (code review 5.12)', () => {
  const configure = () => writeConfig({ kiur: { grade: 5, letter: 'd', schoolYear: '2026/27' }, kirsi: { grade: 2, letter: 'a', schoolYear: '2026/27' } });

  it.each([
    ['no lessons at all', () => fullWeek('00000', '00000'), 'Kiur: EduPage gave no lessons'],
    ['a weekday without lessons', () => fullWeek('11110'), 'Kirsi: no lessons on R'],
    ['no bell times', () => fullWeek('11111', '11111', []), 'EduPage gave no bell times']
  ])('refuses %s, keeps the file and shows the failure', async (_name, answer, reason) => {
    configure();
    tables = answer();
    const before = fs.readFileSync(file, 'utf8');
    const lines: string[] = [];
    expect(await runScheduledTimetableSync(new Date('2026-12-04T10:00:00Z'), (line) => lines.push(line))).toBe('failed');
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
    expect(lines.at(-1)).toContain(reason);
    expect(timetableSyncStatus()).toMatchObject({ configured: true, lastError: expect.stringContaining(reason), lastOkAt: null });
  });

  it('refuses a week with far fewer lessons than the current one, unless forced', () => {
    const days = Array.from({ length: 5 }, () => ({ lessons: Array.from({ length: 8 }, () => 'Matemaatika'), clubs: [], bring: [] }));
    fs.writeFileSync(file, JSON.stringify({ ...example, children: { ...example.children, kirsi: { className: '2A', days } } }));
    expect(() => applyEdupageTimetable(parsed(), { kirsi: { className: '2a' } }, { file }))
      .toThrow('EduPage timetable looks incomplete (Kirsi: 20 lessons a week instead of 40); the current timetable was kept.');
    expect(applyEdupageTimetable(parsed(), { kirsi: { className: '2a' } }, { file, force: true }).changed).toBe(true);
  });

  it('a later good check clears the failure', async () => {
    configure();
    tables = fullWeek('00000');
    await runScheduledTimetableSync(new Date('2026-12-04T10:00:00Z'), () => {});
    tables = fullWeek();
    expect(await runScheduledTimetableSync(new Date('2026-12-12T10:00:00Z'), () => {})).toBe('checked');
    expect(timetableSyncStatus()).toEqual({ configured: true, lastCheckAt: '2026-12-12T10:00:00.000Z', lastOkAt: '2026-12-12T10:00:00.000Z', lastError: null });
  });

  it('keeps the five most recent earlier files', () => {
    for (let round = 0; round < 7; round += 1) {
      // A different class name in the file each round, so every sync rewrites it.
      const current = JSON.parse(fs.readFileSync(file, 'utf8'));
      current.children.kirsi.className = `round ${round}`;
      fs.writeFileSync(file, JSON.stringify(current));
      applyEdupageTimetable(parsed(), { kirsi: { className: '2a' } }, { file });
    }
    const kept = fs.readdirSync(dir).filter((name) => name.startsWith('school-timetable.json.bak')).sort();
    expect(kept).toEqual(['school-timetable.json.bak', 'school-timetable.json.bak.1', 'school-timetable.json.bak.2', 'school-timetable.json.bak.3', 'school-timetable.json.bak.4']);
    // Newest first: .bak is round 6's file, .bak.4 round 2's.
    expect(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')).children.kirsi.className).toBe('round 6');
    expect(JSON.parse(fs.readFileSync(`${file}.bak.4`, 'utf8')).children.kirsi.className).toBe('round 2');
  });

  it('logs which subject a group split kept and remembers the list', async () => {
    writeConfig({ kirsi: { grade: 2, letter: 'a', schoolYear: '2026/27' } });
    table('subjects').data_rows.push({ id: 's3', name: 'Kehaline kasvatus' });
    tables.push({ id: 'groups', data_rows: [{ id: 'g1', classid: 'c1', name: '1. rühm' }, { id: 'g2', classid: 'c1', name: '2. rühm' }] });
    table('lessons').data_rows.push({ id: 'l3', subjectid: 's3', classids: ['c1'], groupids: ['g2'] });
    table('cards').data_rows.push({ id: 'k3', lessonid: 'l3', period: '1', days: '10000' });
    const lines: string[] = [];
    expect(await runScheduledTimetableSync(new Date('2026-12-04T10:00:00Z'), (line) => lines.push(line))).toBe('checked');
    expect(lines).toContain('School timetable: group split, kept Kirsi E 1. tund: Matemaatika (rühmades ka Kehaline kasvatus).');
    expect(readSyncState().splits).toEqual(['Kirsi E 1. tund: Matemaatika (rühmades ka Kehaline kasvatus)']);
  });
});
