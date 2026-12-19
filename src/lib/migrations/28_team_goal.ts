import { type Migration } from '@/lib/migrations/helpers';

export const migration: Migration = {
  id: 28,
  name: 'team_goal',
  checksumSource: 'team_goal:v1:2026-12-19',
  // The sibling team goal (KO, 19.12): one row per Monday–Sunday week in which
  // both children reached it together. The week is the key, so the stars are
  // paid at most once however often the pages ask.
  up: (connection) => {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS team_goal_awards (
        weekStart TEXT PRIMARY KEY,
        kiurCount INTEGER NOT NULL,
        kirsiCount INTEGER NOT NULL,
        target INTEGER NOT NULL,
        minEach INTEGER NOT NULL,
        rewardStars REAL NOT NULL,
        holiday TEXT,
        createdAt TEXT NOT NULL
      );
    `);
  }
};
