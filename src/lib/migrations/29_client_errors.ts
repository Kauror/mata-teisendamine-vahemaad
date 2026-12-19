import { type Migration } from '@/lib/migrations/helpers';

export const migration: Migration = {
  id: 29,
  name: 'client_errors',
  checksumSource: 'client_errors:v1:2026-12-19',
  // Audit 19.12 C3: errors the phones' browsers hit (a crashed page, an
  // unhandled promise) used to vanish. Recorded by POST /api/client-errors,
  // kept 30 days and counted for the parent's Today view.
  up: (connection) => {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS client_errors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        createdAt TEXT NOT NULL,
        message TEXT NOT NULL,
        stack TEXT,
        url TEXT,
        digest TEXT,
        userAgent TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_client_errors_created_at ON client_errors(createdAt);
    `);
  }
};
