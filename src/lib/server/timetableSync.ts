import crypto from 'node:crypto';
import fs from 'node:fs';
import { isoToAppDate } from '@/lib/appDate';
import { edupageTables, mergeIntoTimetableFile, type ChildSource, type EdupageTables } from '@/lib/edupageTimetable';
import { classNamesOn, schoolYearOf, type SchoolConfig } from '@/lib/schoolConfig';
import { parseSchoolTimetable } from '@/lib/schoolTimetable';
import { readSchoolConfig, schoolConfigFile } from '@/lib/server/schoolConfigFile';
import { schoolTimetableFile } from '@/lib/server/schoolTimetableFile';
import { childSource } from '@/lib/timetableSyncSources';
import { afterCheck, syncDecision, type SyncScheduleState } from '@/lib/timetableSyncSchedule';
import type { Learner } from '@/lib/shared/types';

// Fetching the school's EduPage timetable and writing it into
// school-timetable.json, by hand (scripts/sync-school-timetable.ts) or on a
// schedule (startTimetableSyncLoop, from scripts/verified-start.ts). The
// school and the children's classes come from the server's school config
// (lib/server/schoolConfigFile.ts), which is what switches the automatic checks
// on; the class follows the school year by itself. The schedule's state, the
// remembered groups and skipped subjects live next to the timetable in
// school-timetable.sync.json.

const appDateOf = (now: Date) => isoToAppDate(now.toISOString()) ?? '';

export type SyncSources = Partial<Record<Learner, ChildSource>>;

export type SyncState = SyncScheduleState & {
  school?: string;
  children?: SyncSources;
  // Why the last check did not update the timetable (EduPage down, or an
  // answer refused as incomplete). Shown to the parent until a check succeeds.
  lastError?: string;
  // The last check that succeeded, and the group splits it decided.
  lastOkAt?: string;
  splits?: string[];
};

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
  if (!/^[a-z0-9-]+$/.test(school)) throw new Error('school: expected the EduPage subdomain, e.g. example-school.');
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
// The school year turns on 1 September, as the children's classes do
// (lib/schoolConfig.ts): in late August the new year's timetable would be read
// with last year's class names, which by then belong to other children.
export async function currentTimetableNumber(school: string, now = new Date()): Promise<{ number: string; label: string }> {
  const today = appDateOf(now);
  const schoolYear = schoolYearOf(today);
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

export async function fetchEdupageTables(school: string, timetableNumber?: string, now = new Date()): Promise<EdupageTables> {
  const number = timetableNumber ?? (await currentTimetableNumber(school, now)).number;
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

export type SyncResult = { json: ReturnType<typeof mergeIntoTimetableFile>; hash: string; changed: boolean; splits: string[] };

// How many earlier timetables are kept: .bak (the newest), .bak.1 … .bak.4.
export const TIMETABLE_BACKUPS = 5;
// A child's new week with fewer lessons than this share of the old one is
// taken for a half-loaded EduPage answer, not a new timetable.
export const MIN_LESSON_SHARE = 0.6;

const LEARNER_NAMES: Record<Learner, string> = { kiur: 'Kiur', kirsi: 'Kirsi' };

function lessonsPerDay(child: unknown): number[] {
  const days = (child as { days?: unknown } | undefined)?.days;
  if (!Array.isArray(days)) return [];
  return (days as Array<{ lessons?: unknown }>).map((day) => (Array.isArray(day?.lessons) ? day.lessons.filter((name) => typeof name === 'string' && name).length : 0));
}

// Code review 5.12: nothing stopped an empty or half-filled EduPage answer
// from replacing a good timetable. Returns why the new file looks incomplete,
// or null when it can be written. Only the children being synced are judged.
export function incompleteTimetableReason(existing: unknown, json: ReturnType<typeof mergeIntoTimetableFile>, sources: SyncSources): string | null {
  if (json.bells.length === 0) return 'EduPage gave no bell times';
  const oldChildren = (existing as { children?: Record<string, unknown> } | null)?.children ?? {};
  for (const learner of Object.keys(sources) as Learner[]) {
    const fresh = lessonsPerDay(json.children[learner]);
    const total = fresh.reduce((sum, count) => sum + count, 0);
    const name = LEARNER_NAMES[learner];
    if (total === 0) return `${name}: EduPage gave no lessons`;
    const empty = [0, 1, 2, 3, 4].filter((day) => (fresh[day] ?? 0) === 0);
    if (empty.length > 0) return `${name}: no lessons on ${empty.map((day) => ['E', 'T', 'K', 'N', 'R'][day]).join(', ')}`;
    const before = lessonsPerDay(oldChildren[learner]).reduce((sum, count) => sum + count, 0);
    if (before > 0 && total < before * MIN_LESSON_SHARE) return `${name}: ${total} lessons a week instead of ${before}`;
  }
  return null;
}

// .bak is the newest earlier file, as before; older ones move to .bak.1 … .bak.4.
function rotateBackups(file: string) {
  if (!fs.existsSync(file)) return;
  const name = (index: number) => (index === 0 ? `${file}.bak` : `${file}.bak.${index}`);
  for (let index = TIMETABLE_BACKUPS - 2; index >= 0; index -= 1) {
    if (fs.existsSync(name(index))) fs.renameSync(name(index), name(index + 1));
  }
  fs.copyFileSync(file, name(0));
}

// Merges EduPage's timetable into the file. Writes only when the result
// differs, keeping the earlier files as backups. Refuses (throws) when the
// answer looks empty or incomplete, unless `force` (a parent's manual run).
export function applyEdupageTimetable(tables: EdupageTables, sources: SyncSources,
  options: { file?: string; dryRun?: boolean; force?: boolean; log?: (line: string) => void } = {}): SyncResult {
  const file = options.file ?? schoolTimetableFile();
  const existing = readTimetableFile(file);
  const splits: string[] = [];
  const json = mergeIntoTimetableFile(existing, tables, sources, (learner, split) => splits.push(`${LEARNER_NAMES[learner]} ${split}`));
  // A split is decided by the most lessons in the slot; say which was kept.
  splits.forEach((split) => options.log?.(`School timetable: group split, kept ${split}.`));
  parseSchoolTimetable(json); // The app must be able to read what we write.
  const changed = JSON.stringify(json) !== JSON.stringify(existing);
  if (changed) {
    const reason = incompleteTimetableReason(existing, json, sources);
    if (reason && !options.force) throw new Error(`EduPage timetable looks incomplete (${reason}); the current timetable was kept.`);
  }
  if (changed && !options.dryRun) {
    rotateBackups(file);
    writeJsonAtomic(file, json);
  }
  return { json, hash: timetableHash(json), changed, splits };
}

export type TimetableSyncStatus = {
  configured: boolean;
  lastCheckAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
};

// The children's sources for `date`: each configured child's class for that
// school year, with the groups and skipped subjects the sync remembers (groups
// only while the class stays the same).
export function configuredSources(config: SchoolConfig, state: SyncState, date: string): SyncSources {
  const sources: SyncSources = {};
  for (const [learner, className] of Object.entries(classNamesOn(config, date)) as Array<[Learner, string]>) {
    sources[learner] = childSource(className, [], [], false, state.children?.[learner]);
  }
  return sources;
}

// For the parent's screen: whether the automatic checks are on and whether
// the last one failed. A school config that cannot be read counts as on, with
// its error, so the parent sees it.
export function timetableSyncStatus(file = timetableSyncStateFile(), configFile = schoolConfigFile()): TimetableSyncStatus {
  const state = readSyncState(file);
  let configured: boolean;
  let configError: string | null = null;
  try {
    const config = readSchoolConfig(configFile);
    configured = Boolean(config && Object.keys(config.children).length > 0);
  } catch (error) {
    configured = true;
    configError = (error instanceof Error ? error.message : String(error)).slice(0, 300);
  }
  return {
    configured,
    lastCheckAt: state.lastCheckAt ?? null,
    lastOkAt: state.lastOkAt ?? null,
    lastError: configError ?? state.lastError ?? null
  };
}

// One scheduled tick: checks EduPage if the schedule says it is time. Without
// a school config there is nothing to check; an invalid one stops the check.
export async function runScheduledTimetableSync(now = new Date(), log: (line: string) => void = console.log) {
  const stateFile = timetableSyncStateFile();
  const state = readSyncState(stateFile);
  let config: SchoolConfig | null;
  try {
    config = readSchoolConfig();
  } catch (error) {
    log(`School timetable sync stopped: ${error instanceof Error ? error.message : String(error)}`);
    return 'failed' as const;
  }
  if (!config || Object.keys(config.children).length === 0) return 'not-configured' as const;
  const today = appDateOf(now);
  const decision = syncDecision(state, today, now.getTime());
  if (!decision.due) return 'not-due' as const;
  let hash: string | null = null;
  let lastError: string | undefined;
  let splits = state.splits;
  let children = state.children;
  try {
    const sources = configuredSources(config, state, today);
    children = sources;
    const result = applyEdupageTimetable(await fetchEdupageTables(config.school, undefined, now), sources, { log });
    hash = result.hash;
    splits = result.splits;
    log(`School timetable sync (${decision.mode}): ${result.changed ? 'updated from EduPage' : 'no change'}.`);
  } catch (error) {
    lastError = (error instanceof Error ? error.message : String(error)).slice(0, 300);
    log(`School timetable sync failed: ${lastError}`);
  }
  writeSyncState({
    ...afterCheck(state, today, now, hash),
    school: config.school,
    children,
    lastError,
    lastOkAt: hash === null ? state.lastOkAt : now.toISOString(),
    splits
  }, stateFile);
  return hash === null ? 'failed' as const : 'checked' as const;
}

const TICK_MS = 60 * 60 * 1000;

// Hourly ticks for as long as the server runs. Off with SCHOOL_TIMETABLE_SYNC=off.
export function startTimetableSyncLoop() {
  if (process.env.SCHOOL_TIMETABLE_SYNC?.trim().toLowerCase() === 'off') return null;
  if (!fs.existsSync(schoolConfigFile())) console.log(`School timetable sync: no school config at ${schoolConfigFile()}; automatic checks are off until it exists.`);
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
