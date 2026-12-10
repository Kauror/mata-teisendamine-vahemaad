import { type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

// The parent can open a unit's textbook test for the child at once, without
// the unit being reachable or its words test passed (one row = opened).
function addEnglishUnitTestUnlocks(connection: DatabaseConnection) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS english_unit_test_unlocks (
      learner TEXT NOT NULL CHECK (learner IN ('kiur', 'kirsi')),
      unitId TEXT NOT NULL,
      unlockedAt TEXT NOT NULL,
      PRIMARY KEY (learner, unitId),
      FOREIGN KEY (unitId) REFERENCES english_vocab_units(id) ON DELETE CASCADE
    );
  `);
}

export const migration: Migration = {
  id: 21,
  name: 'english_unit_test_unlocks',
  checksumSource: 'english_unit_test_unlocks:v1:2026-12-01',
  up: addEnglishUnitTestUnlocks
};
