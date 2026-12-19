import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { errorLogDirectory, logServerError, pruneErrorLogs, resetErrorLogPruneForTests } from '@/lib/server/errorLog';

// Audit 19.12 C3: server errors are appended to a daily file next to the
// database, and files older than 30 days are deleted.

let dir = '';
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harjutaja-error-log-'));
  resetErrorLogPruneForTests();
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const lines = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);

describe('errorLogDirectory', () => {
  it('is a folder beside the database file, and none for an in-memory database', () => {
    expect(errorLogDirectory('/data/maths-game.sqlite')).toBe(path.join(path.dirname(path.resolve('/data/maths-game.sqlite')), 'error-logs'));
    expect(errorLogDirectory(':memory:')).toBeNull();
  });
});

describe('logServerError', () => {
  it('appends one JSON line per error to the file of its UTC day', async () => {
    const error = Object.assign(new Error('database is locked'), { digest: 'abc123' });
    await logServerError('Korrutusmäng', error, { path: '/api/korrutusmang/rounds' }, { dir, now: new Date('2026-12-19T10:00:00Z') });
    await logServerError('Kaardimäng', 'plain text', {}, { dir, now: new Date('2026-12-19T23:59:00Z') });
    await logServerError('Next', new TypeError('x is undefined'), {}, { dir, now: new Date('2026-12-20T00:01:00Z') });

    expect(fs.readdirSync(dir).sort()).toEqual(['errors-2026-12-19.log', 'errors-2026-12-20.log']);
    const first = lines('errors-2026-12-19.log');
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({ at: '2026-12-19T10:00:00.000Z', label: 'Korrutusmäng', name: 'Error', message: 'database is locked', digest: 'abc123', path: '/api/korrutusmang/rounds' });
    expect(String(first[0].stack)).toContain('database is locked');
    expect(first[1]).toMatchObject({ label: 'Kaardimäng', message: 'plain text' });
    expect(lines('errors-2026-12-20.log')[0]).toMatchObject({ name: 'TypeError', message: 'x is undefined' });
  });

  it('cuts very long fields', async () => {
    await logServerError('Big', new Error('x'.repeat(20_000)), {}, { dir, now: new Date('2026-12-19T10:00:00Z') });
    expect(String(lines('errors-2026-12-19.log')[0].message)).toHaveLength(4000);
  });

  it('never throws when the folder cannot be written, and does nothing without a data directory', async () => {
    const file = path.join(dir, 'not-a-folder');
    fs.writeFileSync(file, '');
    await expect(logServerError('Broken', new Error('boom'), {}, { dir: path.join(file, 'logs') })).resolves.toBeUndefined();
    await expect(logServerError('Memory', new Error('boom'), {}, { dir: null })).resolves.toBeUndefined();
  });

  it('deletes day files older than 30 days on the first write of a day', async () => {
    for (const day of ['2026-11-18', '2026-11-19', '2026-11-20', '2026-12-18']) fs.writeFileSync(path.join(dir, `errors-${day}.log`), '{}\n');
    fs.writeFileSync(path.join(dir, 'keep-me.txt'), '');
    await logServerError('Today', new Error('boom'), {}, { dir, now: new Date('2026-12-19T08:00:00Z') });
    expect(fs.readdirSync(dir).sort()).toEqual(['errors-2026-11-19.log', 'errors-2026-11-20.log', 'errors-2026-12-18.log', 'errors-2026-12-19.log', 'keep-me.txt']);
  });
});

describe('pruneErrorLogs', () => {
  it('keeps the last 30 days and ignores other files', async () => {
    for (const day of ['2025-01-01', '2026-11-29', '2026-11-30', '2026-12-29']) fs.writeFileSync(path.join(dir, `errors-${day}.log`), '');
    fs.writeFileSync(path.join(dir, 'errors-latest.log'), '');
    expect(await pruneErrorLogs(dir, new Date('2026-12-30T12:00:00Z'))).toEqual(expect.arrayContaining(['errors-2025-01-01.log', 'errors-2026-11-29.log']));
    expect(fs.readdirSync(dir).sort()).toEqual(['errors-2026-11-30.log', 'errors-2026-12-29.log', 'errors-latest.log']);
  });

  it('returns nothing for a missing folder', async () => {
    expect(await pruneErrorLogs(path.join(dir, 'missing'))).toEqual([]);
  });
});
