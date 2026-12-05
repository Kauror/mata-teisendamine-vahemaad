import crypto from 'node:crypto';
import fs from 'node:fs';
import { isoToAppDate } from '@/lib/appDate';
import { edupageTables, mergeIntoTimetableFile, type ChildSource, type EdupageTables } from '@/lib/edupageTimetable';
import { parseSchoolTimetable } from '@/lib/schoolTimetable';
import { schoolTimetableFile } from '@/lib/server/schoolTimetableFile';
import { afterCheck, syncDecision, type SyncScheduleState } from '@/lib/timetableSyncSchedule';
import type { Learner } from '@/lib/shared/types';

// Fetching the school's EduPage timetable and writing it into
// school-timetable.json, by hand (scripts/sync-school-timetable.ts) or on a
// schedule (startTimetableSyncLoop, from scripts/verified-start.ts). The
// schedule's state and the children's classes live next to the timetable in
// school-timetable.sync.json; a manual sync writes them there, which is what
// switches the automatic checks on.

const appDateOf = (now: Date) => isoToAppDate(now.toISOString()) ?? '';

export type SyncSources = Partial<Record<Learner, ChildSource>>;

export type SyncState = SyncScheduleState & { school?: string; children?: SyncSources; lastError?: string };

export function timetableSyncStateFile(timetableFile = schoolTimetableFile()) {
  return timetableFile.replace(/(\.json)?$/, '.sync.json');
}

export function readSyncState(file = timetableSyncStateFile()): SyncState {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as SyncState) : {};
  } catch {
    return {};
  }
}

function writeJsonAtomic(file: string, value: unknown) {
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temp, file);
}

export function writeSyncState(state: SyncState, file = timetableSyncStateFile()) {
  writeJsonAtomic(file, state);
}

async function call(school: string, func: string, script: string, args: unknown[]) {
  if (!/^[a-z0-9-]+$/.test(school)) throw new Error('school: expected the EduPage subdomain, e.g. kristiine.');
  const response = await fetch(`https://${school}.edupage.org/timetable/server/${script}?__func=${func}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', Referer: `https://${school}.edupage.org/timetable/` },
    body: JSON.stringify({ __args: args, __gsh: '00000000' }),
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error(`EduPage ${func}: HTTP ${response.status}.`);
  return response.json() as Promise<unknown>;
}

type ViewerTimetable = { tt_num?: unknown; text?: unknown; datefrom?: unknown; hidden?: unknown };

// The timetable in force today: the newest published one that has started.
export async function currentTimetableNumber(school: string, now = new Date()): Promise<{ number: string; label: string }> {
  const today = appDateOf(now);
  const year = Number(today.slice(0, 4));
  const schoolYear = Number(today.slice(5, 7)) >= 8 ? year : year - 1;
  const answer = await call(school, 'getTTViewerData', 'ttviewer.js', [null, schoolYear]) as {
    r?: { regular?: { timetables?: ViewerTimetable[]; default_num?: unknown } };
  };
  const regular = answer.r?.regular;
  const chosen = (regular?.timetables ?? [])
    .filter((tt) => tt.hidden !== true && tt.tt_num !== undefined)
    .filter((tt) => typeof tt.datefrom !== 'string' || tt.datefrom <= today)
    .sort((a, b) => String(a.datefrom ?? '').localeCompare(String(b.datefrom ?? '')))
    .at(-1);
  const number = chosen?.tt_num ?? regular?.default_num;
  if (number === undefined || number === null) throw new Error(`EduPage lists no timetable for ${schoolYear}/${schoolYear + 1}.`);
  return { number: String(number), label: chosen?.text ? String(chosen.text) : '' };
}

export async function fetchEdupageTables(school: string, timetableNumber?: string): Promise<EdupageTables> {
  const number = timetableNumber ?? (await currentTimetableNumber(school)).number;
  return edupageTables(await call(school, 'regularttGetData', 'regulartt.js', [null, number]));
}

function readTimetableFile(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

// What EduPage says, without the family's own clubs and bring lists: a change
// here is a new timetable.
export function timetableHash(json: ReturnType<typeof mergeIntoTimetableFile>) {
  const lessons = Object.fromEntries(Object.entries(json.children).map(([learner, child]) => [learner, {
    className: child.className,
    lessons: Array.isArray(child.days) ? (child.days as Array<{ lessons?: unknown }>).map((day) => day.lessons) : []
  }]));
  return crypto.createHash('sha256').update(JSON.stringify({ bells: json.bells, lessons })).digest('hex').slice(0, 16);
}

export type SyncResult = { json: ReturnType<typeof mergeIntoTimetableFile>; hash: string; changed: boolean };

// Merges EduPage's timetable into the file. Writes only when the result
// differs, keeping the old file as .bak.
export function applyEdupageTimetable(tables: EdupageTables, sources: SyncSources,
  options: { file?: string; dryRun?: boolean } = {}): SyncResult {
  const file = options.file ?? schoolTimetableFile();
  const existing = readTimetableFile(file);
  const json = mergeIntoTimetableFile(existing, tables, sources);
  parseSchoolTimetable(json); // The app must be able to read what we write.
  const changed = JSON.stringify(json) !== JSON.stringify(existing);
  if (changed && !options.dryRun) {
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    writeJsonAtomic(file, json);
  }
  return { json, hash: timetableHash(json), changed };
}

// One scheduled tick: checks EduPage if the schedule says it is time.
export async function runScheduledTimetableSync(now = new Date(), log: (line: string) => void = console.log) {
  const stateFile = timetableSyncStateFile();
  const state = readSyncState(stateFile);
  if (!state.school || !state.children || Object.keys(state.children).length === 0) return 'not-configured' as const;
  const today = appDateOf(now);
  const decision = syncDecision(state, today, now.getTime());
  if (!decision.due) return 'not-due' as const;
  let hash: string | null = null;
  let lastError: string | undefined;
  try {
    const result = applyEdupageTimetable(await fetchEdupageTables(state.school), state.children);
    hash = result.hash;
    log(`School timetable sync (${decision.mode}): ${result.changed ? 'updated from EduPage' : 'no change'}.`);
  } catch (error) {
    lastError = (error instanceof Error ? error.message : String(error)).slice(0, 300);
    log(`School timetable sync failed: ${lastError}`);
  }
  writeSyncState({ ...afterCheck(state, today, now, hash), school: state.school, children: state.children, lastError }, stateFile);
  return hash === null ? 'failed' as const : 'checked' as const;
}

const TICK_MS = 60 * 60 * 1000;

// Hourly ticks for as long as the server runs. Off with SCHOOL_TIMETABLE_SYNC=off.
export function startTimetableSyncLoop() {
  if (process.env.SCHOOL_TIMETABLE_SYNC?.trim().toLowerCase() === 'off') return null;
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    runScheduledTimetableSync()
      .catch((error: unknown) => console.error(`School timetable sync: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => { running = false; });
  };
  const first = setTimeout(tick, 60_000);
  const timer = setInterval(tick, TICK_MS);
  first.unref();
  timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}
