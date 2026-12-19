import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import example from '@/lib/schoolConfig.example.json';
import { classNameOn, classNamesOn, gradeOn, parseSchoolConfig, schoolYearOf } from '@/lib/schoolConfig';
import { readSchoolConfig, schoolConfigFile } from '@/lib/server/schoolConfigFile';

// The class follows the school year by itself (made-up classes throughout).

describe('the school year', () => {
  it('turns on 1 September', () => {
    expect(schoolYearOf('2027-08-31')).toBe(2026);
    expect(schoolYearOf('2027-09-01')).toBe(2027);
    expect(schoolYearOf('2026-12-31')).toBe(2026);
    expect(schoolYearOf('2027-01-01')).toBe(2026);
    expect(() => schoolYearOf('1.9.2027')).toThrow(/YYYY-MM-DD/);
  });
});

describe('a child\'s class on a date', () => {
  const child = { grade: 3, letter: 'a', schoolYear: 2026 };

  it('keeps the grade through the school year, across New Year', () => {
    expect(classNameOn(child, '2026-09-01')).toBe('3a');
    expect(classNameOn(child, '2026-12-31')).toBe('3a');
    expect(classNameOn(child, '2027-01-01')).toBe('3a');
    expect(classNameOn(child, '2027-08-31')).toBe('3a');
  });

  it('moves up a grade every 1 September', () => {
    expect(classNameOn(child, '2027-09-01')).toBe('4a');
    expect(classNameOn(child, '2029-09-01')).toBe('6a');
  });

  it('works backwards too, and refuses grades outside 1–12', () => {
    expect(classNameOn(child, '2026-08-31')).toBe('2a');
    expect(() => gradeOn(child, '2023-09-01')).toThrow(/grade 0/);
    expect(() => gradeOn(child, '2036-09-01')).toThrow(/grade 13/);
  });

  it('names every configured child', () => {
    const config = parseSchoolConfig(example);
    expect(classNamesOn(config, '2027-03-01')).toEqual({ kiur: '5a', kirsi: '2a' });
    expect(classNamesOn(config, '2027-09-01')).toEqual({ kiur: '6a', kirsi: '3a' });
  });
});

describe('the school config', () => {
  it('accepts the example and the school year as "2026/27", "2026/2027" or 2026', () => {
    expect(parseSchoolConfig(example).children.kirsi).toEqual({ grade: 2, letter: 'a', schoolYear: 2026 });
    for (const schoolYear of ['2026/27', '2026/2027', 2026]) {
      expect(parseSchoolConfig({ school: 'x', children: { kiur: { grade: 1, letter: 'D', schoolYear } } }).children.kiur?.schoolYear).toBe(2026);
    }
  });

  it.each([
    [null, /JSON object/],
    [{ children: {} }, /"school"/],
    [{ school: 'Example School', children: {} }, /"school"/],
    [{ school: 'x' }, /"children"/],
    [{ school: 'x', children: { mari: { grade: 1, letter: 'a', schoolYear: 2026 } } }, /unknown child/],
    [{ school: 'x', children: { kiur: { grade: 0, letter: 'a', schoolYear: 2026 } } }, /grade/],
    [{ school: 'x', children: { kiur: { grade: 2, letter: '', schoolYear: 2026 } } }, /letter/],
    [{ school: 'x', children: { kiur: { grade: 2, letter: 'a', schoolYear: '2026/28' } } }, /schoolYear/],
    [{ school: 'x', children: { kiur: { grade: 2, letter: 'a' } } }, /schoolYear/]
  ])('refuses %j', (value, message) => {
    expect(() => parseSchoolConfig(value)).toThrow(message);
  });
});

describe('the school config file', () => {
  const dirs: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });
  const tempDir = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'school-config-'));
    dirs.push(dir);
    return dir;
  };

  it('is SCHOOL_CONFIG_FILE, else school.json next to the timetable file', () => {
    const dir = tempDir();
    vi.stubEnv('SCHOOL_TIMETABLE_FILE', path.join(dir, 'school-timetable.json'));
    expect(schoolConfigFile()).toBe(path.join(dir, 'school.json'));
    vi.stubEnv('SCHOOL_CONFIG_FILE', path.join(dir, 'other.json'));
    expect(schoolConfigFile()).toBe(path.join(dir, 'other.json'));
  });

  it('is null when missing and throws when invalid, without echoing the contents', () => {
    const file = path.join(tempDir(), 'school.json');
    expect(readSchoolConfig(file)).toBeNull();
    fs.writeFileSync(file, '{ "school": "secret-value",');
    expect(() => readSchoolConfig(file)).toThrow(/not valid JSON/);
    expect(() => readSchoolConfig(file)).not.toThrow(/secret-value/);
    fs.writeFileSync(file, JSON.stringify(example));
    expect(readSchoolConfig(file)?.school).toBe('example-school');
  });
});
