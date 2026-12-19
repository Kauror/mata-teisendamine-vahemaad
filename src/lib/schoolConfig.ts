import { LEARNERS, type Learner } from '@/lib/shared/types';

// Which school and which classes the timetable sync fetches. This is private
// family data, so it is not in the repository: the server keeps it in a JSON
// file on the data volume (lib/server/schoolConfigFile.ts), and
// src/lib/schoolConfig.example.json shows the shape with made-up values.
//
// A child's class is given once, for one school year ("grade 3 in 2026/27,
// letter A"), and the class in any later year is worked out from the date: the
// school year changes on 1 September, so the September sync asks for the next
// grade without anyone editing anything. Pure: no file access here.

export type ChildClass = {
  // The grade (1–12) in the school year that starts in `schoolYear`.
  grade: number;
  // The class letter, as EduPage spells it (case does not matter).
  letter: string;
  // The first calendar year of that school year: 2026 for 2026/27.
  schoolYear: number;
};

export type SchoolConfig = {
  // The school's EduPage subdomain (<school>.edupage.org).
  school: string;
  children: Partial<Record<Learner, ChildClass>>;
};

// The school year a date belongs to, by its first calendar year: 1 September
// starts a new one. `date` is a 'YYYY-MM-DD' app date.
export function schoolYearOf(date: string): number {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
  if (!match) throw new Error(`Expected a YYYY-MM-DD date, got "${date}".`);
  const year = Number(match[1]);
  return Number(match[2]) >= 9 ? year : year - 1;
}

// The child's grade on `date`.
export function gradeOn(child: ChildClass, date: string): number {
  const grade = child.grade + (schoolYearOf(date) - child.schoolYear);
  if (grade < 1 || grade > 12) throw new Error(`School config: grade ${grade} on ${date} is outside 1–12; update the school config.`);
  return grade;
}

// The class name to look up on EduPage on `date`: the grade and the letter.
export function classNameOn(child: ChildClass, date: string): string {
  return `${gradeOn(child, date)}${child.letter}`;
}

// "2026/27", "2026/2027" or 2026.
function parseSchoolYear(value: unknown, where: string): number {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 2000 && value <= 2100) return value;
  if (typeof value === 'string') {
    const match = /^(\d{4})\/(\d{2}|\d{4})$/.exec(value.trim());
    if (match) {
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (end === start + 1 || end === (start + 1) % 100) return start;
    }
  }
  throw new Error(`School config: ${where}.schoolYear must look like "2026/27".`);
}

function parseChild(value: unknown, where: string): ChildClass {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`School config: ${where} must be an object.`);
  const { grade, letter, schoolYear } = value as Record<string, unknown>;
  if (typeof grade !== 'number' || !Number.isInteger(grade) || grade < 1 || grade > 12) {
    throw new Error(`School config: ${where}.grade must be a whole number 1–12.`);
  }
  if (typeof letter !== 'string' || !/^\p{L}{1,3}$/u.test(letter.trim())) {
    throw new Error(`School config: ${where}.letter must be the class letter.`);
  }
  return { grade, letter: letter.trim(), schoolYear: parseSchoolYear(schoolYear, where) };
}

// Validates the file's contents. Throws a message that names the bad field
// but never echoes the values.
export function parseSchoolConfig(value: unknown): SchoolConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('School config: expected a JSON object.');
  const { school, children } = value as Record<string, unknown>;
  if (typeof school !== 'string' || !/^[a-z0-9-]+$/.test(school.trim())) {
    throw new Error('School config: "school" must be the EduPage subdomain (lowercase letters, digits, dashes).');
  }
  if (!children || typeof children !== 'object' || Array.isArray(children)) throw new Error('School config: "children" must be an object.');
  const parsed: SchoolConfig['children'] = {};
  for (const [key, child] of Object.entries(children as Record<string, unknown>)) {
    if (!(LEARNERS as readonly string[]).includes(key)) throw new Error(`School config: unknown child "${key}" (expected ${LEARNERS.join(' or ')}).`);
    parsed[key as Learner] = parseChild(child, `children.${key}`);
  }
  return { school: school.trim(), children: parsed };
}

// Every configured child's class name on `date`.
export function classNamesOn(config: SchoolConfig, date: string): Partial<Record<Learner, string>> {
  const names: Partial<Record<Learner, string>> = {};
  for (const learner of LEARNERS) {
    const child = config.children[learner];
    if (child) names[learner] = classNameOn(child, date);
  }
  return names;
}
