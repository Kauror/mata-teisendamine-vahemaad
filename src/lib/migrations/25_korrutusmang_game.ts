import { type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

// Korrutusmäng game layer: time per round (the daily cap), experience and
// crystals per round, the stars attempt it created, duels, fact mastery, the
// parent's settings, cap lifts for a day, prizes and settled weeks.
function addKorrutusmangGame(connection: DatabaseConnection) {
  connection.exec(`
    ALTER TABLE korrutusmang_rounds ADD COLUMN elapsedSeconds INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE korrutusmang_rounds ADD COLUMN xp INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE korrutusmang_rounds ADD COLUMN crystals INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE korrutusmang_rounds ADD COLUMN attemptId INTEGER;
    ALTER TABLE korrutusmang_rounds ADD COLUMN duelId TEXT;
    CREATE TABLE IF NOT EXISTS korrutusmang_facts (
      learner TEXT NOT NULL CHECK (learner IN ('kiur', 'kirsi')),
      factKey TEXT NOT NULL,
      a INTEGER NOT NULL,
      b INTEGER NOT NULL,
      op TEXT NOT NULL CHECK (op IN ('mul', 'div')),
      seen INTEGER NOT NULL DEFAULT 0,
      firstTry INTEGER NOT NULL DEFAULT 0,
      wrong INTEGER NOT NULL DEFAULT 0,
      days INTEGER NOT NULL DEFAULT 0,
      fastDays INTEGER NOT NULL DEFAULT 0,
      lastDay TEXT,
      lastFastDay TEXT,
      learntAt TEXT,
      lastSeenAt TEXT NOT NULL,
      PRIMARY KEY (learner, factKey)
    );
    CREATE TABLE IF NOT EXISTS korrutusmang_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      capMinutes INTEGER NOT NULL DEFAULT 20,
      bossPrizeStars REAL NOT NULL DEFAULT 2,
      weeklyPrizeStars REAL NOT NULL DEFAULT 3,
      familyGoalCrowns INTEGER NOT NULL DEFAULT 120,
      familyGoalStars REAL NOT NULL DEFAULT 1,
      kiurSpeedSeconds INTEGER NOT NULL DEFAULT 8,
      updatedAt TEXT
    );
    INSERT OR IGNORE INTO korrutusmang_settings (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS korrutusmang_cap_lifts (
      learner TEXT NOT NULL CHECK (learner IN ('kiur', 'kirsi')),
      playDate TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      PRIMARY KEY (learner, playDate)
    );
    CREATE TABLE IF NOT EXISTS korrutusmang_profile (
      learner TEXT PRIMARY KEY CHECK (learner IN ('kiur', 'kirsi')),
      companionId TEXT NOT NULL DEFAULT 'rebane',
      crystalsSpent INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS korrutusmang_companions (
      learner TEXT NOT NULL CHECK (learner IN ('kiur', 'kirsi')),
      companionId TEXT NOT NULL,
      cost INTEGER NOT NULL,
      createdAt TEXT NOT NULL,
      PRIMARY KEY (learner, companionId)
    );
    CREATE TABLE IF NOT EXISTS korrutusmang_prizes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      learner TEXT NOT NULL CHECK (learner IN ('kiur', 'kirsi')),
      kind TEXT NOT NULL CHECK (kind IN ('boss', 'weekly', 'family')),
      prizeKey TEXT NOT NULL,
      stars REAL NOT NULL,
      ledgerEntryId INTEGER,
      createdAt TEXT NOT NULL,
      UNIQUE (learner, kind, prizeKey)
    );
    CREATE TABLE IF NOT EXISTS korrutusmang_weeks (
      weekStart TEXT PRIMARY KEY,
      settledAt TEXT NOT NULL,
      resultsJson TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS korrutusmang_duels (
      id TEXT PRIMARY KEY,
      challenger TEXT NOT NULL CHECK (challenger IN ('kiur', 'kirsi')),
      opponent TEXT NOT NULL CHECK (opponent IN ('kiur', 'kirsi')),
      seed INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('open', 'done', 'expired')),
      createdAt TEXT NOT NULL,
      finishedAt TEXT,
      challengerWorld INTEGER NOT NULL,
      challengerScore INTEGER NOT NULL,
      challengerSeconds INTEGER NOT NULL,
      challengerTimelineJson TEXT NOT NULL,
      opponentWorld INTEGER,
      opponentScore INTEGER,
      opponentSeconds INTEGER,
      opponentTimelineJson TEXT,
      winner TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_korrutusmang_duels_status ON korrutusmang_duels(status, createdAt);
  `);
}

export const migration: Migration = {
  id: 25,
  name: 'korrutusmang_game',
  checksumSource: 'korrutusmang_game:v1:2026-12-05',
  up: addKorrutusmangGame
};
