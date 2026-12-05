import { describe, expect, it } from 'vitest';
import {
  appSubjectName,
  classNames,
  classWeek,
  edupageBells,
  edupageTables,
  groupNames,
  mergeIntoTimetableFile
} from '@/lib/edupageTimetable';
import { parseSchoolTimetable } from '@/lib/schoolTimetable';

// A small, made-up EduPage answer in the shape regularttGetData returns.
const answer = {
  r: {
    dbiAccessorRes: {
      tables: [
        { id: 'periods', data_rows: [
          { id: '1', period: '1', starttime: '8:00', endtime: '8:45' },
          { id: '2', period: '2', starttime: '08:55', endtime: '09:40' },
          { id: '3', period: '3', starttime: '09:50', endtime: '10:35' },
          { id: '4', period: '4', starttime: '10:50', endtime: '11:35' }
        ] },
        { id: 'classes', data_rows: [{ id: 'c1', name: '1b', short: '1b' }, { id: 'c4', name: '4c', short: '4c' }] },
        { id: 'groups', data_rows: [
          { id: 'g4all', classid: 'c4', name: 'Terve klass', entireclass: true },
          { id: 'g4p', classid: 'c4', name: 'Poisid', entireclass: false },
          { id: 'g4t', classid: 'c4', name: 'Tüdrukud', entireclass: false }
        ] },
        { id: 'subjects', data_rows: [
          { id: 's1', name: 'Matemaatika' }, { id: 's2', name: 'Eesti keel' }, { id: 's3', name: 'Tööõpetus' },
          { id: 's4', name: 'Käsitöö ja kodundus' }, { id: 's5', name: 'Kehaline kasvatus' }, { id: 's6', name: 'Inimeseõpetus' }
        ] },
        { id: 'lessons', data_rows: [
          { id: 'l1', subjectid: 's1', classids: ['c1'], groupids: [], durationperiods: 1 },
          { id: 'l2', subjectid: 's2', classids: ['c1'], groupids: [], durationperiods: 2 },
          { id: 'l3', subjectid: 's3', classids: ['c4'], groupids: ['g4p'], durationperiods: 1 },
          { id: 'l4', subjectid: 's5', classids: ['c4'], groupids: ['g4t'], durationperiods: 1 },
          { id: 'l5', subjectid: 's6', classids: ['c4'], groupids: ['g4all'], durationperiods: 1 }
        ] },
        { id: 'cards', data_rows: [
          { id: 'k1', lessonid: 'l1', period: '2', days: '10000', weeks: '1' },
          { id: 'k2', lessonid: 'l2', period: '3', days: '10000', weeks: '1' },
          { id: 'k3', lessonid: 'l1', period: '1', days: '00100', weeks: '01' },
          { id: 'k4', lessonid: 'l3', period: '1', days: '01000', weeks: '1' },
          { id: 'k5', lessonid: 'l4', period: '1', days: '01000', weeks: '1' },
          { id: 'k6', lessonid: 'l5', period: '2', days: '01000', weeks: '1' }
        ] }
      ]
    }
  }
};

const tables = edupageTables(answer);

describe('the EduPage timetable', () => {
  it('reads bells in order with zero-padded times', () => {
    expect(edupageBells(tables)).toEqual([['08:00', '08:45'], ['08:55', '09:40'], ['09:50', '10:35'], ['10:50', '11:35']]);
    expect(classNames(tables)).toEqual(['1b', '4c']);
    expect(groupNames(tables, '4C')).toEqual(['Poisid', 'Tüdrukud']);
  });

  it('maps EduPage subject names onto the app subjects', () => {
    expect(appSubjectName('matemaatika')).toBe('Matemaatika');
    expect(appSubjectName('Tööõpetus')).toBe('Kunst / tööõpetus');
    expect(appSubjectName('Kunst/Tööõpetus')).toBe('Kunst / tööõpetus');
    expect(appSubjectName('Digitund')).toBe('Digioskused');
    expect(appSubjectName('TAÕ')).toBe('Tehnoloogiline avastusõpe');
    expect(appSubjectName('Klassijuhataja infotund')).toBe('Klassijuhataja tund');
    expect(appSubjectName('Mudilaskoor')).toBe('Mudilaskoor');
    expect(appSubjectName('Alkeemia')).toBeNull();
  });

  it('builds a class week: double lessons fill both bells, second-week cards are skipped', () => {
    expect(classWeek(tables, '1b').days).toEqual([[null, 'Matemaatika', 'Eesti keel', 'Eesti keel'], [], [], [], []]);
  });

  it('takes every group by default, and follows a chosen group', () => {
    const week = classWeek(tables, '4c');
    expect(week.days[1]).toEqual(['Kunst / tööõpetus', 'Inimeseõpetus']);
    expect(week.splits).toEqual(['T 1. tund: Kunst / tööõpetus (rühmades ka Kehaline kasvatus)']);
    expect(classWeek(tables, '4c', ['Poisid']).days[1]).toEqual(['Kunst / tööõpetus', 'Inimeseõpetus']);
    expect(classWeek(tables, '4c', ['tüdrukud']).days[1]).toEqual(['Kehaline kasvatus', 'Inimeseõpetus']);
    expect(() => classWeek(tables, '4c', ['Rühm 3'])).toThrow(/no group/);
    expect(() => classWeek(tables, '9z')).toThrow(/Classes: 1b, 4c/);
  });

  it('leaves out subjects the child does not take, keeping a subject that shares the slot', () => {
    expect(classWeek(tables, '1b', [], ['matemaatika']).days[0]).toEqual([null, null, 'Eesti keel', 'Eesti keel']);
    expect(classWeek(tables, '1b', [], ['Eesti keel']).days[0]).toEqual([null, 'Matemaatika']);
    const week = classWeek(tables, '4c', [], ['Kunst/Tööõpetus']);
    expect(week.days[1]).toEqual(['Kehaline kasvatus', 'Inimeseõpetus']);
    expect(week.splits).toEqual([]);
    const json = mergeIntoTimetableFile({}, tables, { kirsi: { className: '1b', skip: ['Matemaatika'] } }) as {
      children: Record<string, { days: Array<{ lessons: unknown }> }>
    };
    expect(json.children.kirsi.days[0].lessons).toEqual([null, null, 'Eesti keel', 'Eesti keel']);
  });

  it('merges into the timetable file and keeps clubs and what to bring', () => {
    const existing = {
      version: 1,
      bells: [['08:00', '08:45']],
      children: {
        kiur: { className: 'OLD', days: [{ lessons: ['Matemaatika'], clubs: [], bring: [] }] },
        kirsi: { className: '1B', days: [{ lessons: [], clubs: [{ name: 'Laulukoor', start: '13:00', end: '13:45' }], bring: ['Spordiriided'] }] }
      }
    };
    const json = mergeIntoTimetableFile(existing, tables, { kirsi: { className: '1b' } });
    const data = parseSchoolTimetable(json);
    expect(data.bells).toHaveLength(4);
    expect(data.children.kirsi.className).toBe('1B');
    expect(data.children.kirsi.days).toHaveLength(5);
    expect(data.children.kirsi.days[0]).toEqual({
      lessons: [null, 'Matemaatika', 'Eesti keel', 'Eesti keel'],
      clubs: [{ name: 'Laulukoor', start: 13 * 60, end: 13 * 60 + 45 }],
      bring: ['Spordiriided']
    });
    // A child not named keeps their lessons.
    expect(data.children.kiur.className).toBe('OLD');
    expect(data.children.kiur.days[0].lessons).toEqual(['Matemaatika']);
  });

  it('refuses subjects the app does not know, naming them', () => {
    const odd = structuredClone(answer) as { r: { dbiAccessorRes: { tables: Array<{ id: string; data_rows: object[] }> } } };
    odd.r.dbiAccessorRes.tables[3].data_rows.push({ id: 's9', name: 'Alkeemia' });
    odd.r.dbiAccessorRes.tables[4].data_rows.push({ id: 'l9', subjectid: 's9', classids: ['c1'], groupids: [], durationperiods: 1 });
    odd.r.dbiAccessorRes.tables[5].data_rows.push({ id: 'k9', lessonid: 'l9', period: '1', days: '00010', weeks: '1' });
    expect(() => mergeIntoTimetableFile({}, edupageTables(odd), { kirsi: { className: '1b' } })).toThrow(/Alkeemia/);
  });

  it('rejects an answer without tables', () => {
    expect(() => edupageTables({ r: {} })).toThrow(/no timetable tables/);
  });
});
