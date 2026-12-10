import { type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

// Korrutusmäng weekly challenge counts only crowns a round newly earned (its
// crowns above the level's best before it), so replaying an easy level adds
// nothing. Existing rounds are backfilled in the order they were played.
function addKorrutusmangNewCrowns(connection: DatabaseConnection) {
  connection.exec(`
    ALTER TABLE korrutusmang_rounds ADD COLUMN newCrowns INTEGER NOT NULL DEFAULT 0;
    UPDATE korrutusmang_rounds SET newCrowns = MAX(0, crowns - COALESCE((
      SELECT MAX(earlier.crowns) FROM korrutusmang_rounds AS earlier
      WHERE earlier.learner = korrutusmang_rounds.learner AND earlier.levelId = korrutusmang_rounds.levelId AND earlier.id < korrutusmang_rounds.id
    ), 0));
  `);
}

export const migration: Migration = {
  id: 26,
  name: 'korrutusmang_new_crowns',
  checksumSource: 'korrutusmang_new_crowns:v1:2026-12-09',
  up: addKorrutusmangNewCrowns
};
