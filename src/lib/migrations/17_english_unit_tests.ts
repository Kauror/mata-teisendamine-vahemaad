import { type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

function addEnglishUnitTests(connection: DatabaseConnection) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS english_unit_test_variants (
      unitNumber INTEGER NOT NULL CHECK (unitNumber BETWEEN 1 AND 999),
      variant TEXT NOT NULL CHECK (variant IN ('A', 'B')),
      title TEXT NOT NULL,
      contentJson TEXT NOT NULL,
      contentHash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      importedAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      PRIMARY KEY (unitNumber, variant)
    );

    CREATE TABLE IF NOT EXISTS english_unit_test_attempts (
      id TEXT PRIMARY KEY,
      learner TEXT NOT NULL CHECK (learner IN ('kiur', 'kirsi')),
      unitId TEXT NOT NULL,
      unitNumber INTEGER NOT NULL,
      variant TEXT NOT NULL CHECK (variant IN ('A', 'B')),
      contentHash TEXT NOT NULL,
      contentJson TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'submitted', 'returned', 'approved')),
      answersJson TEXT NOT NULL DEFAULT '{}',
      marksJson TEXT NOT NULL DEFAULT '{}',
      parentComment TEXT,
      revision INTEGER NOT NULL DEFAULT 0,
      submissions INTEGER NOT NULL DEFAULT 0,
      earned REAL,
      total REAL,
      grade INTEGER,
      passed INTEGER CHECK (passed IN (0, 1)),
      attemptId INTEGER,
      startedAt TEXT NOT NULL,
      submittedAt TEXT,
      returnedAt TEXT,
      approvedAt TEXT,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (unitId) REFERENCES english_vocab_units(id),
      FOREIGN KEY (attemptId) REFERENCES attempts(id)
    );
    -- At most one unfinished test per child and unit.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_english_unit_test_open
      ON english_unit_test_attempts(learner, unitId) WHERE status <> 'approved';
    CREATE INDEX IF NOT EXISTS idx_english_unit_test_status
      ON english_unit_test_attempts(status, submittedAt);
  `);
}

export const migration: Migration = {
  id: 17,
  name: 'english_unit_tests',
  checksumSource: 'english_unit_tests:v1:2026-11-20',
  up: addEnglishUnitTests
};
