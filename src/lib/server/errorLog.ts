import fs from 'node:fs';
import path from 'node:path';

// Server errors on disk (audit 19.12 C3): until now they went only to the
// container's console, which a restart or `docker logs` rotation loses. Each
// error is also appended as one JSON line to error-logs/errors-YYYY-MM-DD.log
// (UTC day) next to the SQLite file — /data in production. Files older than
// 30 days are deleted. Writing is asynchronous and swallows its own failures:
// logging must never throw or hold up a response.

export const ERROR_LOG_RETENTION_DAYS = 30;
const MAX_FIELD = 4000;
const FILE_PATTERN = /^errors-(\d{4}-\d{2}-\d{2})\.log$/;

// The database file as lib/db.ts configuredDatabaseFile() resolves it, read
// here directly so that logging never loads the SQLite module (offline sync
// and other lazy routes must stay loadable without it).
const databaseFileFromEnv = () => process.env.MATHS_GAME_DB_FILE || '/data/maths-game.sqlite';

// The folder, or null when there is no data directory (an in-memory test DB).
export function errorLogDirectory(databaseFile = databaseFileFromEnv()): string | null {
  if (!databaseFile || databaseFile === ':memory:') return null;
  return path.join(path.dirname(path.resolve(databaseFile)), 'error-logs');
}

export const errorLogFileName = (now: Date) => `errors-${now.toISOString().slice(0, 10)}.log`;

function cut(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const text = typeof value === 'string' ? value : String(value);
  return text.slice(0, MAX_FIELD);
}

export function errorLogLine(label: string, error: unknown, now: Date, extra: Record<string, unknown> = {}) {
  const record: Record<string, unknown> = { at: now.toISOString(), label: cut(label) };
  if (error instanceof Error) {
    record.name = error.name;
    record.message = cut(error.message);
    record.stack = cut(error.stack);
    const digest = (error as { digest?: unknown }).digest;
    if (digest !== undefined) record.digest = cut(digest);
  } else {
    record.message = cut(error);
  }
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined && !(key in record)) record[key] = typeof value === 'number' ? value : cut(value);
  }
  return `${JSON.stringify(record)}\n`;
}

// Deletes errors-*.log files whose day is more than 30 days before `now`.
export async function pruneErrorLogs(dir: string, now = new Date()): Promise<string[]> {
  const cutoff = new Date(now.getTime() - ERROR_LOG_RETENTION_DAYS * 86_400_000).toISOString().slice(0, 10);
  const removed: string[] = [];
  let names: string[];
  try {
    names = await fs.promises.readdir(dir);
  } catch {
    return removed;
  }
  for (const name of names) {
    const day = FILE_PATTERN.exec(name)?.[1];
    if (!day || day >= cutoff) continue;
    try {
      await fs.promises.unlink(path.join(dir, name));
      removed.push(name);
    } catch { /* gone already or not ours to delete: leave it */ }
  }
  return removed;
}

let lastPrunedDay: string | null = null;

// Appends one error. Never rejects; callers fire and forget (`void`).
export async function logServerError(
  label: string,
  error: unknown,
  extra: Record<string, unknown> = {},
  options: { dir?: string | null; now?: Date } = {}
): Promise<void> {
  try {
    const dir = options.dir === undefined ? errorLogDirectory() : options.dir;
    if (!dir) return;
    const now = options.now ?? new Date();
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.appendFile(path.join(dir, errorLogFileName(now)), errorLogLine(label, error, now, extra), 'utf8');
    const day = now.toISOString().slice(0, 10);
    if (lastPrunedDay !== day) {
      lastPrunedDay = day;
      await pruneErrorLogs(dir, now);
    }
  } catch { /* a full or read-only disk must not break the request */ }
}

export function resetErrorLogPruneForTests() {
  lastPrunedDay = null;
}
