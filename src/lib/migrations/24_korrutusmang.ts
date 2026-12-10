import { type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

// Korrutusmäng (multiplication game, Kaur 5.12): each child's best crowns per
// level, and every finished round. A round row is keyed by the id the device
// minted, so a retried finish returns the stored result instead of counting
// twice. The server re-creates the questions from level + seed and grades the
// answers itself.
function addKorrutusmang(connection: DatabaseConnection) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS korrutusmang_progress (
      learner TEXT NOT NULL CHECK (learner IN ('kiur', 'kirsi')),
      levelId TEXT NOT NULL,
      bestCrowns INTEGER NOT NULL DEFAULT 0,
      plays INTEGER NOT NULL DEFAULT 0,
      updatedAt TEXT NOT NULL,
      PRIMARY KEY (learner, levelId)
    );
    CREATE TABLE IF NOT EXISTS korrutusmang_rounds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clientRoundId TEXT NOT NULL UNIQUE,
      learner TEXT NOT NULL CHECK (learner IN ('kiur', 'kirsi')),
      levelId TEXT NOT NULL,
      seed INTEGER NOT NULL,
      generatorVersion TEXT NOT NULL,
      startedAt TEXT,
      completedAt TEXT NOT NULL,
      playDate TEXT NOT NULL,
      total INTEGER NOT NULL,
      firstTryCorrect INTEGER NOT NULL,
      wrong INTEGER NOT NULL,
      finished INTEGER NOT NULL,
      crowns INTEGER NOT NULL,
      answersJson TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_korrutusmang_rounds_learner_date ON korrutusmang_rounds(learner, playDate);
  `);
}

export const migration: Migration = {
  id: 24,
  name: 'korrutusmang',
  checksumSource: 'korrutusmang:v1:2026-12-05',
  up: addKorrutusmang
};
