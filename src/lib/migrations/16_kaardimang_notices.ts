import { type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

// Kaardimäng one-shot notices (Kaur, 31.10): which player has dismissed the
// results splash or the last-days reminder of which competition.
function addKaardimangNotices(connection: DatabaseConnection) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS kaardimang_notices (
      competitionId INTEGER NOT NULL,
      player TEXT NOT NULL CHECK (player IN ('kiur', 'kirsi', 'kairi', 'kaur')),
      kind TEXT NOT NULL CHECK (kind IN ('results', 'last_days')),
      seenAt TEXT NOT NULL,
      PRIMARY KEY (competitionId, player, kind)
    );
  `);
}

export const migration: Migration = {
  id: 16,
  name: 'kaardimang_notices',
  checksumSource: 'kaardimang_notices:v1:2026-10-31',
  up: addKaardimangNotices
};
