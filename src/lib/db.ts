import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { migrations, type DatabaseConnection, type Migration } from '@/lib/migrations';

/**
 * The application has historically imported a singleton `db` object directly.
 * Keep that API, but defer opening SQLite (and therefore migrations) until the
 * first actual database operation. Merely importing a route during `next build`
 * is now side-effect free.
 */
export type { DatabaseConnection } from '@/lib/migrations';

export function expectedSchemaMigrationCount() {
  return migrations.length;
}

function migrationChecksum(migration: Migration) {
  return createHash('sha256')
    .update(`${migration.id}:${migration.name}:${migration.checksumSource}`)
    .digest('hex');
}

// `upTo` stops after that migration (tests of a later migration's data copy).
export function runMigrations(connection: DatabaseConnection, upTo = Number.POSITIVE_INFINITY) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      checksum TEXT NOT NULL,
      appliedAt TEXT NOT NULL
    )
  `);

  const applied = connection.prepare('SELECT id, name, checksum FROM schema_migrations ORDER BY id').all() as Array<{
    id: number;
    name: string;
    checksum: string;
  }>;
  const byId = new Map(applied.map((row) => [row.id, row]));

  for (const migration of migrations) {
    if (migration.id > upTo) break;
    const checksum = migrationChecksum(migration);
    const previous = byId.get(migration.id);
    if (previous) {
      if (previous.name !== migration.name || previous.checksum !== checksum) {
        throw new Error(`Migration checksum mismatch for ${migration.id}:${migration.name}.`);
      }
      continue;
    }

    connection.exec('BEGIN IMMEDIATE');
    try {
      migration.up(connection);
      connection.prepare(`
        INSERT INTO schema_migrations (id, name, checksum, appliedAt)
        VALUES (?, ?, ?, ?)
      `).run(migration.id, migration.name, checksum, new Date().toISOString());
      connection.exec('COMMIT');
    } catch (error) {
      connection.exec('ROLLBACK');
      throw error;
    }
  }
}

// Open the SQLite file with the standard pragmas but WITHOUT running application
// migrations. Used to take a pre-migration backup (RTM2-H01) before the normal
// migrating open touches the schema or data.
export function openRawConnection(filename: string): DatabaseConnection {
  if (filename !== ':memory:') {
    const parentDir = path.dirname(filename);
    if (!fs.existsSync(parentDir)) fs.mkdirSync(parentDir, { recursive: true });
  }
  const connection = new Database(filename, { timeout: 30000 }) as DatabaseConnection;
  connection.pragma('busy_timeout = 30000');
  connection.pragma('foreign_keys = ON');
  if (filename !== ':memory:') connection.pragma('journal_mode = WAL');
  return connection;
}

export function openDatabase(filename: string): DatabaseConnection {
  const connection = openRawConnection(filename);
  runMigrations(connection);
  return connection;
}

export function configuredDatabaseFile() {
  return process.env.MATHS_GAME_DB_FILE || '/data/maths-game.sqlite';
}

let singleton: DatabaseConnection | null = null;

export function getDatabase(): DatabaseConnection {
  if (!singleton) {
    if (process.env.NEXT_PHASE === 'phase-production-build') {
      throw new Error('Database access is disabled during next build. Make the route dynamic and access SQLite at request time.');
    }
    if (
      process.env.NODE_ENV === 'production' &&
      configuredDatabaseFile() !== ':memory:' &&
      process.env.DATABASE_STARTUP_VERIFIED !== '1'
    ) {
      throw new Error('Refusing unverified production database startup. Use the verified startup workflow.');
    }
    singleton = openDatabase(configuredDatabaseFile());
  }
  return singleton;
}

export function closeDatabaseForTests() {
  statementCache.clear();
  statementCacheOwner = null;
  if (!singleton) return;
  singleton.close();
  singleton = null;
}

export type CachedStatement = ReturnType<DatabaseConnection['prepare']>;

// Prepared statements keyed by their exact SQL text (SRV-09). `db.prepare`
// compiles anew on every call; hot paths (the sync/projection loop) use `stmt`
// so each statement is compiled once per connection. The cache belongs to one
// connection: it is dropped when the singleton is closed or replaced, so a
// statement is never run against a closed or different database. Callers must
// not switch a cached statement into raw/pluck/expand mode, because that state
// would leak to the next caller.
const statementCache = new Map<string, CachedStatement>();
let statementCacheOwner: DatabaseConnection | null = null;

export function stmt(sql: string): CachedStatement {
  const connection = getDatabase();
  if (statementCacheOwner !== connection) {
    statementCache.clear();
    statementCacheOwner = connection;
  }
  let statement = statementCache.get(sql);
  if (!statement) {
    statement = connection.prepare(sql);
    statementCache.set(sql, statement);
  }
  return statement;
}

const db = new Proxy({} as DatabaseConnection, {
  get(_target, property) {
    const connection = getDatabase() as unknown as Record<PropertyKey, unknown>;
    const value = connection[property];
    return typeof value === 'function' ? value.bind(connection) : value;
  }
});

export default db;
