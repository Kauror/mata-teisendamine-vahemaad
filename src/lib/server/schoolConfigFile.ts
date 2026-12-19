import fs from 'node:fs';
import path from 'node:path';
import { parseSchoolConfig, type SchoolConfig } from '@/lib/schoolConfig';
import { schoolTimetableFile } from '@/lib/server/schoolTimetableFile';

// Where the school config (lib/schoolConfig.ts) lives: SCHOOL_CONFIG_FILE, or
// school.json next to the timetable file (/data/school.json in production, on
// the data volume, outside git). Development without SCHOOL_TIMETABLE_FILE
// uses the gitignored data/school.json.
export function schoolConfigFile() {
  const configured = process.env.SCHOOL_CONFIG_FILE?.trim();
  if (configured) return path.resolve(configured);
  if (process.env.SCHOOL_TIMETABLE_FILE?.trim() || process.env.NODE_ENV === 'production') {
    return path.join(path.dirname(schoolTimetableFile()), 'school.json');
  }
  return path.join(process.cwd(), 'data', 'school.json');
}

// The config, or null when the file does not exist. An unreadable or invalid
// file throws: the sync must stop rather than guess a school or a class.
export function readSchoolConfig(file = schoolConfigFile()): SchoolConfig | null {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`School config ${file}: not valid JSON.`);
  }
  return parseSchoolConfig(value);
}
