import { KNOWN_SUBJECTS } from '@/lib/schoolTimetable';
import type { Learner } from '@/lib/shared/types';

// Turns the school's public EduPage timetable (aSc Timetables) into the
// lessons and bells of school-timetable.json. Pure: the fetching and file
// writing live in scripts/sync-school-timetable.ts.
//
// EduPage answers regularttGetData with { r: { dbiAccessorRes: { tables: [
//   { id: 'periods', data_rows: [{ id, period, starttime, endtime }] },
//   { id: 'classes', data_rows: [{ id, name, short }] },
//   { id: 'groups', data_rows: [{ id, classid, name, entireclass }] },
//   { id: 'subjects', data_rows: [{ id, name, short }] },
//   { id: 'lessons', data_rows: [{ id, subjectid, classids, groupids, durationperiods }] },
//   { id: 'cards', data_rows: [{ id, lessonid, period, days, weeks }] },
//   { id: 'daysdefs', data_rows: [{ id, vals }] } ] } } }
// `days` and `weeks` are bit strings ("01000" is Tuesday).

type Row = Record<string, unknown>;

export type EdupageTables = Record<string, Row[]>;

export function edupageTables(answer: unknown): EdupageTables {
  const tables = (answer as { r?: { dbiAccessorRes?: { tables?: unknown } } })?.r?.dbiAccessorRes?.tables;
  if (!Array.isArray(tables)) throw new Error('EduPage answer has no timetable tables.');
  const out: EdupageTables = {};
  for (const table of tables as Row[]) {
    if (typeof table?.id === 'string' && Array.isArray(table.data_rows)) out[table.id] = table.data_rows as Row[];
  }
  for (const needed of ['periods', 'classes', 'subjects', 'lessons', 'cards']) {
    if (!out[needed]) throw new Error(`EduPage answer has no "${needed}" table.`);
  }
  return out;
}

// EduPage subject names that mean one of the app's subjects. Matching ignores
// case; a name the app already knows needs no entry.
const ALIASES: Record<string, string> = {
  'kunst': 'Kunst / tööõpetus',
  'tööõpetus': 'Kunst / tööõpetus',
  'kunst ja tööõpetus': 'Kunst / tööõpetus',
  'käsitöö ja kodundus': 'Kunst / tööõpetus',
  'tehnoloogiaõpetus': 'Kunst / tööõpetus',
  'tehnoloogia': 'Kunst / tööõpetus',
  'kehaline': 'Kehaline kasvatus',
  'liikumisõpetus': 'Kehaline kasvatus',
  'eesti keel ja kirjandus': 'Eesti keel',
  'lugemine': 'Eesti keel',
  'inglise': 'Inglise keel',
  'a-võõrkeel (inglise keel)': 'Inglise keel',
  'loodus': 'Loodusõpetus',
  'digi': 'Digioskused',
  'digitund': 'Digioskused',
  'informaatika': 'Digioskused',
  'taõ': 'Tehnoloogiline avastusõpe',
  'klassijuhataja infotund': 'Klassijuhataja tund',
  'klassijuhataja tund': 'Klassijuhataja tund',
  'klassijuhatajatund': 'Klassijuhataja tund',
  'koor': 'Mudilaskoor',
  'mudilaskoor': 'Mudilaskoor'
};

export function appSubjectName(edupageName: string): string | null {
  // "Kunst/Tööõpetus" and "Kunst / tööõpetus" are the same subject.
  const normal = (name: string) => name.trim().replace(/\s*\/\s*/g, ' / ').replace(/\s+/g, ' ').toLocaleLowerCase('et');
  const key = normal(edupageName);
  const known = KNOWN_SUBJECTS.find((name) => normal(name) === key);
  return known ?? ALIASES[key] ?? null;
}

const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
const ids = (value: unknown) => (Array.isArray(value) ? value.map(text) : []);

export function classNames(tables: EdupageTables): string[] {
  return tables.classes.map((row) => text(row.name)).filter(Boolean);
}

// The group names of a class other than the whole class (e.g. "Poisid", "1. rühm").
export function groupNames(tables: EdupageTables, className: string): string[] {
  const klass = findClass(tables, className);
  return (tables.groups ?? [])
    .filter((row) => text(row.classid) === text(klass.id) && row.entireclass !== true)
    .map((row) => text(row.name))
    .filter(Boolean);
}

function findClass(tables: EdupageTables, className: string): Row {
  const wanted = className.trim().toLocaleLowerCase('et');
  const klass = tables.classes.find((row) => text(row.name).trim().toLocaleLowerCase('et') === wanted
    || text(row.short).trim().toLocaleLowerCase('et') === wanted);
  if (!klass) throw new Error(`No class "${className}" on EduPage. Classes: ${classNames(tables).join(', ')}.`);
  return klass;
}

// The teaching periods in bell order. Period "0" or a lunch row without times
// is left out, since the app has no lesson there.
function orderedPeriods(tables: EdupageTables) {
  return tables.periods
    .map((row) => ({ period: text(row.period || row.id), start: text(row.starttime), end: text(row.endtime) }))
    .filter((row) => /^\d{1,2}:\d{2}$/.test(row.start) && /^\d{1,2}:\d{2}$/.test(row.end))
    .map((row) => ({ ...row, start: row.start.padStart(5, '0'), end: row.end.padStart(5, '0') }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

export function edupageBells(tables: EdupageTables): Array<[string, string]> {
  return orderedPeriods(tables).map((row) => [row.start, row.end]);
}

function dayBits(card: Row, tables: EdupageTables): string {
  const days = text(card.days);
  if (/^[01]+$/.test(days)) return days;
  const def = (tables.daysdefs ?? []).find((row) => text(row.id) === text(card.daysdefid ?? card.days));
  const vals = def && Array.isArray(def.vals) ? def.vals.map(text) : [];
  return vals.find((value) => /^[01]+$/.test(value)) ?? '';
}

// Every second week ("01" in a two-week cycle) does not fit a single week grid;
// the first week of the cycle is the one shown.
function inFirstWeek(card: Row): boolean {
  const weeks = text(card.weeks);
  return !/^[01]+$/.test(weeks) || weeks[0] === '1';
}

export type ClassWeek = {
  // Monday..Friday, indexed by bell; null is a free period. Trailing frees trimmed.
  days: Array<Array<string | null>>;
  // EduPage subject names with no app subject, for the error message.
  unknownSubjects: string[];
  // Slots where the class splits into groups with different subjects.
  splits: string[];
};

// One class's week. `groups` picks the child's own groups where the class
// splits (e.g. English or PE): a lesson for a group the child is not in is
// left out. Without groups every group's lessons count ("English is English,
// whichever group"); where groups have different subjects at the same time,
// the subject most of the class's lessons in that slot have wins (the first
// listed on a tie), and the slot is reported in `splits`. `skip` names app
// subjects the child does not take (e.g. a choir the child is not in): they
// are left out, so their slot is free unless another subject shares it.
export function classWeek(tables: EdupageTables, className: string, groups: ReadonlyArray<string> = [],
  skip: ReadonlyArray<string> = []): ClassWeek {
  const klass = findClass(tables, className);
  const classId = text(klass.id);
  const periods = orderedPeriods(tables);
  const bellOf = new Map(periods.map((row, index) => [row.period, index]));
  const subjects = new Map(tables.subjects.map((row) => [text(row.id), text(row.name)]));
  const classGroups = (tables.groups ?? []).filter((row) => text(row.classid) === classId);
  const wantedGroups = groups.map((name) => name.trim().toLocaleLowerCase('et'));
  for (const name of wantedGroups) {
    if (!classGroups.some((row) => text(row.name).trim().toLocaleLowerCase('et') === name)) {
      throw new Error(`Class ${className} has no group "${name}". Groups: ${groupNames(tables, className).join(', ') || 'none'}.`);
    }
  }
  const groupById = new Map(classGroups.map((row) => [text(row.id), row]));
  const lessonFits = (lesson: Row) => {
    if (!ids(lesson.classids).includes(classId)) return false;
    const own = ids(lesson.groupids).map((id) => groupById.get(id)).filter((row): row is Row => Boolean(row));
    if (own.length === 0 || own.some((row) => row.entireclass === true)) return true;
    if (wantedGroups.length === 0) return true;
    return own.some((row) => wantedGroups.includes(text(row.name).trim().toLocaleLowerCase('et')));
  };
  const skipped = new Set(skip.map((name) => (appSubjectName(name) ?? name.trim()).toLocaleLowerCase('et')));
  const lessons = new Map(tables.lessons.filter(lessonFits).map((row) => [text(row.id), row]));

  const slots: Array<Array<Map<string, number>>> = Array.from({ length: 5 }, () => periods.map(() => new Map<string, number>()));
  const unknown = new Set<string>();
  for (const card of tables.cards) {
    const lesson = lessons.get(text(card.lessonid));
    if (!lesson || !inFirstWeek(card)) continue;
    const first = bellOf.get(text(card.period));
    if (first === undefined) continue;
    const edupageName = subjects.get(text(lesson.subjectid)) ?? '';
    const name = appSubjectName(edupageName);
    if (!name) { unknown.add(edupageName || text(lesson.subjectid)); continue; }
    if (skipped.has(name.toLocaleLowerCase('et'))) continue;
    const length = Math.max(1, Number(lesson.durationperiods) || 1);
    const bits = dayBits(card, tables);
    for (let day = 0; day < 5; day += 1) {
      if (bits[day] !== '1') continue;
      for (let offset = 0; offset < length && first + offset < periods.length; offset += 1) {
        const slot = slots[day][first + offset];
        slot.set(name, (slot.get(name) ?? 0) + 1);
      }
    }
  }

  const splits: string[] = [];
  const days = slots.map((day, dayIndex) => {
    const lessonsOfDay = day.map((names, bell) => {
      if (names.size === 0) return null;
      const ranked = [...names.entries()].sort((a, b) => b[1] - a[1]);
      if (ranked.length > 1) {
        // The first name is the one kept.
        splits.push(`${['E', 'T', 'K', 'N', 'R'][dayIndex]} ${bell + 1}. tund: ${ranked[0][0]} (rühmades ka ${ranked.slice(1).map(([name]) => name).join(' / ')})`);
      }
      return ranked[0][0];
    });
    while (lessonsOfDay.length > 0 && lessonsOfDay[lessonsOfDay.length - 1] === null) lessonsOfDay.pop();
    return lessonsOfDay;
  });
  return { days, unknownSubjects: [...unknown].sort(), splits };
}

type FileDay = { lessons?: unknown; clubs?: unknown; bring?: unknown };
type FileChild = { className?: unknown; days?: unknown };

export type ChildSource = { className: string; groups?: ReadonlyArray<string>; skip?: ReadonlyArray<string> };

// Writes EduPage's bells and each child's lessons and class name into an
// existing school-timetable.json (or a new one), keeping the clubs and the
// "what to bring" lists that EduPage does not know about.
//
// `onSplit` hears every slot where the class splits into groups with different
// subjects and which one was kept, so the choice is never made silently
// (code review 5.12): the sync logs it and keeps the last list in its state.
export function mergeIntoTimetableFile(
  existing: unknown,
  tables: EdupageTables,
  sources: Partial<Record<Learner, ChildSource>>,
  onSplit: (learner: Learner, split: string) => void = () => {}
) {
  const base = (existing && typeof existing === 'object' ? existing : {}) as { children?: Record<string, FileChild> };
  const children: Record<string, FileChild> = { ...(base.children ?? {}) };
  const unknownSubjects = new Set<string>();
  for (const learner of ['kiur', 'kirsi'] as const) {
    const source = sources[learner];
    const old = children[learner] ?? {};
    const oldDays = Array.isArray(old.days) ? (old.days as FileDay[]) : [];
    if (!source) {
      children[learner] = { className: old.className ?? '', days: oldDays };
      continue;
    }
    const week = classWeek(tables, source.className, source.groups, source.skip);
    week.unknownSubjects.forEach((name) => unknownSubjects.add(name));
    week.splits.forEach((split) => onSplit(learner, split));
    children[learner] = {
      className: source.className.toUpperCase(),
      days: week.days.map((lessons, index) => ({
        lessons,
        clubs: Array.isArray(oldDays[index]?.clubs) ? oldDays[index].clubs : [],
        bring: Array.isArray(oldDays[index]?.bring) ? oldDays[index].bring : []
      }))
    };
  }
  if (unknownSubjects.size > 0) {
    throw new Error(`EduPage subjects the app does not know yet: ${[...unknownSubjects].join(', ')}. `
      + 'Add them to SUBJECTS in src/lib/schoolTimetable.ts, or to ALIASES in src/lib/edupageTimetable.ts.');
  }
  return { ...base, version: 1, bells: edupageBells(tables), children };
}
