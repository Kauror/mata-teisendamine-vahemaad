import { type Migration } from '@/lib/migrations/helpers';

export const migration: Migration = {
  id: 23,
  name: 'sticker_album',
  checksumSource: 'sticker_album:v1:2026-12-05',
  // Kleepsualbum: the stickers each child has bought with stars. The
  // catalogue itself is code (lib/stickers.ts); a child owns a sticker at
  // most once. purchaseId points at the store_purchases row that paid for it.
  up: (connection) => {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS child_stickers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        learner TEXT NOT NULL,
        stickerId TEXT NOT NULL,
        purchaseId INTEGER,
        acquiredAt TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_child_stickers_learner_sticker ON child_stickers(learner, stickerId);
    `);
  }
};
