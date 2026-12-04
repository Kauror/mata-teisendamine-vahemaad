import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  classNames,
  edupageTables,
  groupNames,
  mergeIntoTimetableFile,
  type ChildSource,
  type EdupageTables
} from '../src/lib/edupageTimetable';
import { parseSchoolTimetable } from '../src/lib/schoolTimetable';
import { schoolTimetableFile } from '../src/lib/server/schoolTimetableFile';

// Pulls the children's lessons and the bell times from the school's public
// EduPage timetable into school-timetable.json. Clubs and "what to bring"
// stay as they are in the file. Run it where the file lives (the server).
//
//   npm run timetable:sync -- --list                    classes on EduPage
//   npm run timetable:sync -- --list --kiur 4a          and that class's groups
//   npm run timetable:sync -- --kiur 4a --kirsi 1b --dry-run
//   npm run timetable:sync -- --kiur 4a --kiur-group "Poisid" --kirsi 1b
//
// The file is SCHOOL_TIMETABLE_FILE (as for the app), or --file. The old file
// is kept next to it as .bak. The running app picks the new file up by itself.

const { values } = parseArgs({
  options: {
    school: { type: 'string', default: 'kristiine' },
    kiur: { type: 'string' },
    kirsi: { type: 'string' },
    'kiur-group': { type: 'string', multiple: true, default: [] },
    'kirsi-group': { type: 'string', multiple: true, default: [] },
    file: { type: 'string' },
    timetable: { type: 'string' },
    'from-json': { type: 'string' },
    list: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false }
  }
});

async function call(func: string, script: string, args: unknown[]) {
  const school = values.school!;
  if (!/^[a-z0-9-]+$/.test(school)) throw new Error('--school: expected the EduPage subdomain, e.g. kristiine.');
  const response = await fetch(`https://${school}.edupage.org/timetable/server/${script}?__func=${func}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', Referer: `https://${school}.edupage.org/timetable/` },
    body: JSON.stringify({ __args: args, __gsh: '00000000' })
  });
  if (!response.ok) throw new Error(`EduPage ${func}: HTTP ${response.status}.`);
  return response.json() as Promise<unknown>;
}

type ViewerTimetable = { tt_num?: unknown; text?: unknown; datefrom?: unknown; hidden?: unknown };

// The timetable in force today: the newest published one that has started.
async function currentTimetableNumber(): Promise<string> {
  if (values.timetable) return values.timetable;
  const now = new Date();
  const schoolYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const answer = await call('getTTViewerData', 'ttviewer.js', [null, schoolYear]) as {
    r?: { regular?: { timetables?: ViewerTimetable[]; default_num?: unknown } };
  };
  const regular = answer.r?.regular;
  const today = now.toISOString().slice(0, 10);
  const published = (regular?.timetables ?? [])
    .filter((tt) => tt.hidden !== true && tt.tt_num !== undefined)
    .filter((tt) => typeof tt.datefrom !== 'string' || tt.datefrom <= today)
    .sort((a, b) => String(a.datefrom ?? '').localeCompare(String(b.datefrom ?? '')));
  const chosen = published.at(-1);
  const number = chosen?.tt_num ?? regular?.default_num;
  if (number === undefined || number === null) throw new Error(`EduPage lists no timetable for ${schoolYear}/${schoolYear + 1}.`);
  console.log(`EduPage timetable ${String(number)}${chosen?.text ? ` (${String(chosen.text)})` : ''}.`);
  return String(number);
}

async function loadTables(): Promise<EdupageTables> {
  if (values['from-json']) return edupageTables(JSON.parse(fs.readFileSync(values['from-json'], 'utf8')));
  return edupageTables(await call('regularttGetData', 'regulartt.js', [null, await currentTimetableNumber()]));
}

function readExisting(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

function describe(json: ReturnType<typeof mergeIntoTimetableFile>) {
  const weekdays = ['E', 'T', 'K', 'N', 'R'];
  for (const learner of ['kiur', 'kirsi'] as const) {
    const child = json.children[learner] as { className?: string; days?: Array<{ lessons: Array<string | null> }> };
    console.log(`\n${learner} ${child.className ?? ''}`);
    (child.days ?? []).forEach((day, index) => console.log(`  ${weekdays[index]}: ${day.lessons.map((name) => name ?? '–').join(', ')}`));
  }
}

async function main() {
  const tables = await loadTables();
  if (values.list) {
    console.log(`Classes: ${classNames(tables).join(', ')}`);
    for (const learner of ['kiur', 'kirsi'] as const) {
      const className = values[learner];
      if (className) console.log(`${className} groups: ${groupNames(tables, className).join(', ') || 'none'}`);
    }
    return;
  }
  const sources: Partial<Record<'kiur' | 'kirsi', ChildSource>> = {};
  if (values.kiur) sources.kiur = { className: values.kiur, groups: values['kiur-group'] };
  if (values.kirsi) sources.kirsi = { className: values.kirsi, groups: values['kirsi-group'] };
  if (!sources.kiur && !sources.kirsi) throw new Error('Name a class: --kiur 4a and/or --kirsi 1b (see --list).');

  const file = values.file ? path.resolve(values.file) : schoolTimetableFile();
  const json = mergeIntoTimetableFile(readExisting(file), tables, sources);
  parseSchoolTimetable(json); // The app must be able to read what we write.
  describe(json);
  if (values['dry-run']) {
    console.log(`\nDry run: ${file} not changed.`);
    return;
  }
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(json, null, 2)}\n`);
  fs.renameSync(temp, file);
  console.log(`\nWrote ${file}.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
