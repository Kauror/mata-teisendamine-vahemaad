import { type Migration } from '@/lib/migrations/helpers';

export const migration: Migration = {
  id: 30,
  name: 'content_runway_notices',
  checksumSource: 'content_runway_notices:v1:2026-12-19',
  // "Content running out" (Kaur 19.12, lib/contentRunway.ts): the warning the
  // parent's devices last got for a child's finite set — 'low', then 'empty',
  // each once. contentTotal is the set's size when it was sent; new content
  // changes the size and the warnings start over.
  up: (connection) => {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS content_runway_notices (
        learner TEXT NOT NULL CHECK (learner IN ('kiur', 'kirsi')),
        setId TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('low', 'empty')),
        contentTotal INTEGER NOT NULL,
        sentAt TEXT NOT NULL,
        PRIMARY KEY (learner, setId)
      );
    `);
  }
};
