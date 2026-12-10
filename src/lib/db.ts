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

// Prepared statements keyed by their exact SQL text (SRV-09). Both `stmt` and
// `db.prepare` (through the proxy below) compile each statement once per
// connection. The cache belongs to one connection: it is dropped when the
// singleton is closed or replaced, so a statement is never run against a closed
// or different database. Callers must not switch a cached statement into
// raw/pluck/expand mode or bind it, and must not run the same SQL again while
// iterating it, because that state would leak to the next caller; nothing in
// src or scripts does (checked 10.12). A few queries build an IN (?, ?, ...)
// list of varying length, so the cache is capped and drops its oldest entry.
const STATEMENT_CACHE_LIMIT = 1000;
const statementCache = new Map<string, CachedStatement>();
let statementCacheOwner: DatabaseConnection | null = null;

// Tests that count which queries a request runs used to spy on
// connection.prepare; with the cache a repeated query is not prepared again,
// so they listen here instead. Called for every stmt / db.prepare call.
const statementObservers = new Set<(sql: string) => void>();

export function observeStatementsForTests(listener: (sql: string) => void): () => void {
  statementObservers.add(listener);
  return () => statementObservers.delete(listener);
}

export function stmt(sql: string): CachedStatement {
  if (statementObservers.size > 0) for (const listener of statementObservers) listener(sql);
  const connection = getDatabase();
  if (statementCacheOwner !== connection) {
    statementCache.clear();
    statementCacheOwner = connection;
  }
  let statement = statementCache.get(sql);
  if (!statement) {
    statement = connection.prepare(sql);
    if (statementCache.size >= STATEMENT_CACHE_LIMIT) statementCache.delete(statementCache.keys().next().value!);
    statementCache.set(sql, statement);
  }
  return statement;
}

// `db.prepare(sql)` on the default export is `stmt(sql)`: the same cached
// statement. Every other property is the live connection's.
const db = new Proxy({} as DatabaseConnection, {
  get(_target, property) {
    if (property === 'prepare') return stmt;
    const connection = getDatabase() as unknown as Record<PropertyKey, unknown>;
    const value = connection[property];
    return typeof value === 'function' ? value.bind(connection) : value;
  }
});

export default db;
