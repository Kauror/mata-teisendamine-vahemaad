import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import db, { openDatabase, type DatabaseConnection } from '@/lib/db';
import {
  pruneOldPracticeDetail,
  retentionCutoff,
  retentionMode,
  runNightlyRetention
} from '@/lib/server/practiceHistoryRetention';
import { existingUnitsForImport } from '@/lib/server/vocabulary/units';

const NOW = new Date('2029-03-10T02:30:00.000Z'); // 04:30 in Tallinn
const OLD = '2026-05-01T10:00:00.000Z'; // older than two years at NOW
const RECENT = '2028-11-01T10:00:00.000Z';

function seed(connection: DatabaseConnection) {
  const at = '2026-01-01T00:00:00.000Z';
  connection.prepare("INSERT INTO english_vocab_units (id, unitNumber, title, published, contentVersion, createdAt, updatedAt) VALUES ('u', 3, 'T', 1, 1, ?, ?)").run(at, at);
  for (const id of ['w1', 'w2']) {
    connection.prepare("INSERT INTO english_vocab_words (id, unitId, position, estonian, english, createdAt, updatedAt) VALUES (?, 'u', 1, ?, ?, ?, ?)").run(id, id, id, at, at);
  }
  const session = connection.prepare(`
    INSERT INTO english_vocab_sessions (id, learner, unitId, scopeKey, mode, status, stateJson, startedAt, updatedAt, completedAt)
    VALUES (?, 'kiur', 'u', 'u', 'test', ?, '{}', ?, ?, ?)
  `);
  session.run('old', 'completed', OLD, OLD, OLD);
  session.run('recent', 'completed', RECENT, RECENT, RECENT);
  // Started long ago and never finished: kept whole, it can still be continued.
  session.run('open', 'active', OLD, OLD, null);
  const event = connection.prepare(`
    INSERT INTO english_vocab_events (sessionId, learner, unitId, wordId, phase, roundNumber, correct, answer, expected, createdAt)
    VALUES (?, 'kiur', 'u', ?, 'full', 1, ?, ?, ?, ?)
  `);
  for (const sessionId of ['old', 'recent', 'open']) {
    const createdAt = sessionId === 'recent' ? RECENT : OLD;
    event.run(sessionId, 'w1', 1, 'w1', 'w1', createdAt);
    event.run(sessionId, 'w2', 0, 'wrong', 'w2', createdAt);
  }
  connection.prepare(`
    INSERT INTO english_vocab_word_stats (learner, wordId, testCorrect, testWrong, lastAttemptAt, updatedAt)
    VALUES ('kiur', 'w1', 3, 0, ?, ?), ('kiur', 'w2', 0, 3, ?, ?)
  `).run(RECENT, RECENT, RECENT, RECENT);
  connection.prepare(`
    INSERT INTO english_vocab_test_rounds (sessionId, learner, unitId, roundNumber, kind, total, correct, wrongWordIdsJson, answerCount, passed, completedAt)
    VALUES ('old', 'kiur', 'u', 1, 'full', 2, 1, '["w2"]', 2, 0, ?)
  `).run(OLD);
  connection.prepare("INSERT INTO english_vocab_progress (learner, unitId, studyCompletedAt, updatedAt) VALUES ('kiur', 'u', ?, ?)").run(OLD, OLD);
  connection.prepare(`
    INSERT INTO attempts (id, createdAt, category, difficulty, questionCount, score, elapsedSeconds, questions, learner, protocolVersion, rewardSettlementStatus)
    VALUES (1, ?, 'Korrutamine', 'Lihtne', 10, 10, 60, '[{"q":1}]', 'kiur', 2, 'eligible')
  `).run(OLD);
}

// Every row of every table except the one being pruned, so totals, stars,
// the star ledger, progress and anything derived from them must not move.
function snapshotExceptEvents(connection: DatabaseConnection): string {
  const tables = (connection.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'english_vocab_events'
    ORDER BY name
  `).all() as Array<{ name: string }>).map((row) => row.name);
  return JSON.stringify(tables.map((name) => [
    name,
    (connection.prepare(`SELECT * FROM "${name}"`).all() as unknown[]).map((row) => JSON.stringify(row)).sort()
  ]));
}

function eventSessions(connection: DatabaseConnection) {
  return (connection.prepare('SELECT sessionId FROM english_vocab_events ORDER BY id').all() as Array<{ sessionId: string }>).map((row) => row.sessionId);
}

describe('practice-history retention on a temporary database file', () => {
  let dir: string;
  let connection: DatabaseConnection;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harjutaja-retention-'));
    connection = openDatabase(path.join(dir, 'test.sqlite'));
    seed(connection);
  });

  afterEach(() => {
    connection.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('removes answer detail of completed sessions older than two years and keeps everything else byte-identical', () => {
    const before = snapshotExceptEvents(connection);
    const result = pruneOldPracticeDetail({ now: NOW }, connection);
    expect(result).toEqual({ cutoff: '2027-03-10T02:30:00.000Z', dryRun: false, englishVocabEvents: 2 });
    expect(eventSessions(connection)).toEqual(['recent', 'recent', 'open', 'open']);
    expect(snapshotExceptEvents(connection)).toBe(before);
  });

  it('a dry run only counts', () => {
    const before = snapshotExceptEvents(connection);
    expect(pruneOldPracticeDetail({ now: NOW, dryRun: true }, connection).englishVocabEvents).toBe(2);
    expect(eventSessions(connection)).toHaveLength(6);
    expect(snapshotExceptEvents(connection)).toBe(before);
  });

  it('deletes nothing today: nothing is two years old yet', () => {
    expect(pruneOldPracticeDetail({ now: new Date('2026-12-19T12:00:00.000Z') }, connection).englishVocabEvents).toBe(0);
    expect(eventSessions(connection)).toHaveLength(6);
  });

  it('is idempotent', () => {
    pruneOldPracticeDetail({ now: NOW }, connection);
    const after = snapshotExceptEvents(connection);
    expect(pruneOldPracticeDetail({ now: NOW }, connection).englishVocabEvents).toBe(0);
    expect(snapshotExceptEvents(connection)).toBe(after);
  });
});

describe('practice-history retention in the app database', () => {
  beforeEach(() => {
    db.pragma('foreign_keys = OFF');
    db.exec(`
      DELETE FROM english_vocab_events; DELETE FROM english_vocab_test_rounds; DELETE FROM english_vocab_word_stats;
      DELETE FROM english_vocab_sessions; DELETE FROM english_vocab_progress; DELETE FROM english_vocab_words;
      DELETE FROM english_vocab_units; DELETE FROM attempts;
      DELETE FROM parent_settings WHERE key = 'practice_history_retention_last';
    `);
    db.pragma('foreign_keys = ON');
    seed(db);
  });

  it('pruned words still count as having history, so an import keeps them', () => {
    const before = existingUnitsForImport();
    db.exec('DELETE FROM english_vocab_events');
    expect(existingUnitsForImport()).toEqual(before);
    expect(before[0].words.every((word) => word.hasHistory)).toBe(true);
  });

  it('runs once a night after 03:00 Tallinn time', () => {
    expect(runNightlyRetention(new Date('2029-03-10T00:30:00.000Z'), 'on')).toBeNull(); // 02:30 Tallinn
    expect(runNightlyRetention(NOW, 'on')?.englishVocabEvents).toBe(2);
    expect(runNightlyRetention(new Date('2029-03-10T20:00:00.000Z'), 'on')).toBeNull();
  });

  it('off does nothing and dry-run deletes nothing', () => {
    expect(runNightlyRetention(NOW, 'off')).toBeNull();
    expect(runNightlyRetention(NOW, 'dry-run')).toMatchObject({ dryRun: true, englishVocabEvents: 2 });
    expect(eventSessions(db)).toHaveLength(6);
  });

  it('reads the mode switch, defaulting to on', () => {
    expect(retentionMode(undefined)).toBe('on');
    expect(retentionMode(' Dry-Run ')).toBe('dry-run');
    expect(retentionMode('off')).toBe('off');
    expect(retentionCutoff(new Date('2028-02-29T12:00:00.000Z'))).toBe('2026-03-01T12:00:00.000Z');
  });
});
