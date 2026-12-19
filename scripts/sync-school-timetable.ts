import path from 'node:path';
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import { classNames, edupageTables, groupNames, type EdupageTables } from '../src/lib/edupageTimetable';
import { schoolTimetableFile } from '../src/lib/server/schoolTimetableFile';
import {
  applyEdupageTimetable,
  currentTimetableNumber,
  fetchEdupageTables,
  readSyncState,
  timetableSyncStateFile,
  writeSyncState,
  type SyncSources
} from '../src/lib/server/timetableSync';
import { afterCheck } from '../src/lib/timetableSyncSchedule';
import { childSource } from '../src/lib/timetableSyncSources';
import { todayDateString } from '../src/lib/appDate';
import { classNamesOn, type SchoolConfig } from '../src/lib/schoolConfig';
import { readSchoolConfig, schoolConfigFile } from '../src/lib/server/schoolConfigFile';

// Pulls the children's lessons and the bell times from the school's public
// EduPage timetable into school-timetable.json. Clubs and "what to bring"
// stay as they are in the file. Run it where the file lives (the server).
//
// The school and the classes come from the server's school config
// (school.json next to the timetable, or SCHOOL_CONFIG_FILE; the shape is in
// src/lib/schoolConfig.example.json), the class worked out for today's school
// year. --school, --kiur and --kirsi override it for one run.
//
//   tsx scripts/sync-school-timetable.ts --list                classes on EduPage
//   tsx scripts/sync-school-timetable.ts --list --kiur 5a      and that class's groups
//   tsx scripts/sync-school-timetable.ts --dry-run             what the config's classes would get
//   tsx scripts/sync-school-timetable.ts --kiur-group "Poisid"
//   tsx scripts/sync-school-timetable.ts --kirsi-skip Kunst
//
// --kiur-skip / --kirsi-skip leave out a subject the child does not take. The
// skip list is remembered in school-timetable.sync.json: a later run without
// the flag keeps it (code review 5.12: re-running the sync used to bring the
// skipped subject back). --kiur-skip-none / --kirsi-skip-none clear it. Groups are
// remembered the same way while the class stays the same.
//
// An answer that looks empty or half-filled (a weekday without lessons, or far
// fewer lessons than the current file) is refused; --force writes it anyway.
// Where a class splits into groups with different subjects, the subject kept
// is printed.
//
// The file is SCHOOL_TIMETABLE_FILE (as for the app), or --file. The earlier
// files are kept next to it as .bak (newest) and .bak.1 … .bak.4. The running
// app picks the new file up by itself.
// A real (not dry) run remembers the groups and skipped subjects in
// school-timetable.sync.json; the server's automatic checks
// (lib/server/timetableSync.ts) run while the school config exists.

const { values } = parseArgs({
  options: {
    school: { type: 'string' },
    config: { type: 'string' },
    kiur: { type: 'string' },
    kirsi: { type: 'string' },
    'kiur-group': { type: 'string', multiple: true, default: [] },
    'kirsi-group': { type: 'string', multiple: true, default: [] },
    'kiur-skip': { type: 'string', multiple: true, default: [] },
    'kirsi-skip': { type: 'string', multiple: true, default: [] },
    'kiur-skip-none': { type: 'boolean', default: false },
    'kirsi-skip-none': { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    file: { type: 'string' },
    timetable: { type: 'string' },
    'from-json': { type: 'string' },
    list: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false }
  }
});

const file = values.file ? path.resolve(values.file) : schoolTimetableFile();
// --config, SCHOOL_CONFIG_FILE, school.json next to --file, or the default.
const configFile = values.config
  ? path.resolve(values.config)
  : values.file && !process.env.SCHOOL_CONFIG_FILE?.trim() ? path.join(path.dirname(file), 'school.json') : schoolConfigFile();
// Read in main(), so a bad file ends with its message like any other error.
let config: SchoolConfig | null = null;
let configClasses: Partial<Record<'kiur' | 'kirsi', string>> = {};

function schoolName(): string {
  const school = values.school ?? config?.school;
  if (!school) throw new Error(`No school: put "school" (the EduPage subdomain) in ${configFile}, or pass --school.`);
  return school;
}

function classOf(learner: 'kiur' | 'kirsi'): string | undefined {
  return values[learner] ?? configClasses[learner];
}

async function loadTables(): Promise<EdupageTables> {
  if (values['from-json']) return edupageTables(JSON.parse(fs.readFileSync(values['from-json'], 'utf8')));
  const school = schoolName();
  if (values.timetable) return fetchEdupageTables(school, values.timetable);
  const current = await currentTimetableNumber(school);
  console.log(`EduPage timetable ${current.number}${current.label ? ` (${current.label})` : ''}.`);
  return fetchEdupageTables(school, current.number);
}

function describe(children: Record<string, { className?: unknown; days?: unknown }>) {
  const weekdays = ['E', 'T', 'K', 'N', 'R'];
  for (const learner of ['kiur', 'kirsi'] as const) {
    const child = children[learner] ?? {};
    console.log(`\n${learner} ${String(child.className ?? '')}`);
    const days = Array.isArray(child.days) ? (child.days as Array<{ lessons: Array<string | null> }>) : [];
    days.forEach((day, index) => console.log(`  ${weekdays[index]}: ${day.lessons.map((name) => name ?? '–').join(', ')}`));
  }
}

async function main() {
  config = readSchoolConfig(configFile);
  configClasses = config ? classNamesOn(config, todayDateString()) : {};
  const tables = await loadTables();
  if (values.list) {
    console.log(`Classes: ${classNames(tables).join(', ')}`);
    for (const learner of ['kiur', 'kirsi'] as const) {
      const className = classOf(learner);
      if (className) console.log(`${className} groups: ${groupNames(tables, className).join(', ') || 'none'}`);
    }
    return;
  }
  const stateFile = timetableSyncStateFile(file);
  const state = readSyncState(stateFile);
  const sources: SyncSources = {};
  for (const learner of ['kiur', 'kirsi'] as const) {
    const className = classOf(learner);
    if (!className) continue;
    const source = childSource(className, values[`${learner}-group`] ?? [], values[`${learner}-skip`] ?? [],
      values[`${learner}-skip-none`] === true, state.children?.[learner]);
    sources[learner] = source;
    if (source.skip?.length) console.log(`${learner}: leaving out ${source.skip.join(', ')}.`);
  }
  if (!sources.kiur && !sources.kirsi) throw new Error(`No classes: set the children in ${configFile}, or pass --kiur and/or --kirsi (see --list).`);

  const result = applyEdupageTimetable(tables, sources, { file, dryRun: values['dry-run'], force: values.force, log: console.log });
  describe(result.json.children);
  if (values['dry-run']) {
    console.log(`\nDry run: ${file} not changed.`);
    return;
  }
  console.log(result.changed ? `\nWrote ${file}.` : `\n${file} already matches EduPage.`);
  if (values['from-json']) return;
  const children = { ...(state.children ?? {}), ...sources };
  const now = new Date();
  writeSyncState({
    ...afterCheck(state, todayDateString(), now, result.hash),
    school: schoolName(),
    children,
    lastError: undefined,
    lastOkAt: now.toISOString(),
    splits: result.splits
  }, stateFile);
  console.log(`Automatic checks on for ${Object.entries(children).map(([learner, source]) => `${learner} ${source.className}`).join(', ')} (${stateFile}).`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
