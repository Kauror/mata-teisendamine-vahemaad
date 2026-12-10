import type Database from 'better-sqlite3';

// Shared by the schema migrations in this folder (split out of lib/db.ts,
// review 10.12).
export type DatabaseConnection = InstanceType<typeof Database>;

export type Migration = {
  id: number;
  name: string;
  checksumSource: string;
  up: (connection: DatabaseConnection) => void;
};

export function hasColumn(connection: DatabaseConnection, table: string, column: string) {
  const rows = connection.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}

export function addColumn(connection: DatabaseConnection, table: string, column: string, definition: string) {
  if (!hasColumn(connection, table, column)) {
    connection.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function assertNoDuplicateClientAttemptIds(connection: DatabaseConnection) {
  const duplicate = connection.prepare(`
    SELECT clientAttemptId, COUNT(*) AS count
    FROM attempts
    WHERE clientAttemptId IS NOT NULL
    GROUP BY clientAttemptId
    HAVING COUNT(*) > 1
    LIMIT 1
  `).get() as { clientAttemptId: string; count: number } | undefined;
  if (duplicate) {
    throw new Error(`Migration blocked: duplicate clientAttemptId ${duplicate.clientAttemptId} (${duplicate.count} rows).`);
  }
}
