import { hashSecret } from '@/lib/auth/password';
import { addColumn, assertNoDuplicateClientAttemptIds, type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

function applyProtocolV2Schema(connection: DatabaseConnection) {
  assertNoDuplicateClientAttemptIds(connection);

  addColumn(connection, 'attempts', 'clientCorrectedCompletedAt', 'TEXT');
  addColumn(connection, 'attempts', 'effectiveCompletedAt', 'TEXT');
  addColumn(connection, 'attempts', 'completionDate', 'TEXT');
  addColumn(connection, 'attempts', 'clockStatus', "TEXT NOT NULL DEFAULT 'legacy'");
  addColumn(connection, 'attempts', 'clockSkewMs', 'INTEGER');
  addColumn(connection, 'attempts', 'rewardPolicyVersion', 'TEXT');
  addColumn(connection, 'attempts', 'rewardEngineVersion', 'INTEGER');
  addColumn(connection, 'attempts', 'rewardRevision', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(connection, 'attempts', 'generatorVersion', 'TEXT');
  addColumn(connection, 'attempts', 'runnerId', 'TEXT');
  addColumn(connection, 'attempts', 'runnerVersion', 'TEXT');
  addColumn(connection, 'attempts', 'rotationVersion', 'INTEGER');
  addColumn(connection, 'attempts', 'runnerSeed', 'TEXT');
  addColumn(connection, 'attempts', 'questionIdsJson', 'TEXT');
  addColumn(connection, 'attempts', 'protocolVersion', 'INTEGER NOT NULL DEFAULT 1');

  addColumn(connection, 'point_ledger', 'effectiveDate', 'TEXT');
  addColumn(connection, 'point_ledger', 'idempotencyKey', 'TEXT');
  addColumn(connection, 'point_ledger', 'rewardRevision', 'INTEGER');

  connection.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_attempts_client_attempt_id
      ON attempts(clientAttemptId) WHERE clientAttemptId IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_attempts_completion_order
      ON attempts(learner, completionDate, effectiveCompletedAt, clientAttemptId, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_point_ledger_idempotency_key
      ON point_ledger(idempotencyKey) WHERE idempotencyKey IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_point_ledger_effective_date
      ON point_ledger(learner, effectiveDate);

    CREATE TABLE IF NOT EXISTS reward_policy_versions (
      version TEXT PRIMARY KEY,
      contentHash TEXT NOT NULL UNIQUE,
      policyJson TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      supersedesVersion TEXT,
      FOREIGN KEY (supersedesVersion) REFERENCES reward_policy_versions(version)
    );

    CREATE TABLE IF NOT EXISTS reward_policy_current (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      version TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (version) REFERENCES reward_policy_versions(version)
    );

    CREATE TABLE IF NOT EXISTS catalogue_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      learner TEXT NOT NULL,
      catalogueVersion TEXT NOT NULL,
      deviceId TEXT,
      rewardPolicyVersion TEXT NOT NULL,
      generatorVersion TEXT NOT NULL,
      runnerVersion TEXT NOT NULL,
      runnerContractsJson TEXT NOT NULL DEFAULT '{}',
      rotationVersion INTEGER NOT NULL,
      issuedAt TEXT NOT NULL,
      validUntil TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      UNIQUE(learner, catalogueVersion, deviceId),
      FOREIGN KEY (rewardPolicyVersion) REFERENCES reward_policy_versions(version)
    );

    CREATE TABLE IF NOT EXISTS reward_projection_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      learner TEXT NOT NULL,
      fromDate TEXT NOT NULL,
      throughDate TEXT NOT NULL,
      engineVersion INTEGER NOT NULL,
      triggerAttemptId INTEGER,
      status TEXT NOT NULL,
      detailJson TEXT,
      createdAt TEXT NOT NULL,
      completedAt TEXT,
      FOREIGN KEY (triggerAttemptId) REFERENCES attempts(id)
    );

    CREATE TABLE IF NOT EXISTS attempt_reward_components (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attemptId INTEGER NOT NULL,
      componentKey TEXT NOT NULL,
      revision INTEGER NOT NULL,
      canonicalAmount REAL NOT NULL,
      previousCanonicalAmount REAL NOT NULL,
      deltaAmount REAL NOT NULL,
      policyVersion TEXT NOT NULL,
      effectiveDate TEXT NOT NULL,
      ledgerEntryId INTEGER,
      projectionRunId INTEGER,
      createdAt TEXT NOT NULL,
      UNIQUE(attemptId, componentKey, revision),
      FOREIGN KEY (attemptId) REFERENCES attempts(id),
      FOREIGN KEY (policyVersion) REFERENCES reward_policy_versions(version),
      FOREIGN KEY (ledgerEntryId) REFERENCES point_ledger(id),
      FOREIGN KEY (projectionRunId) REFERENCES reward_projection_runs(id)
    );

    CREATE INDEX IF NOT EXISTS idx_reward_components_attempt_component
      ON attempt_reward_components(attemptId, componentKey, revision DESC);
    CREATE INDEX IF NOT EXISTS idx_reward_components_effective_date
      ON attempt_reward_components(effectiveDate, attemptId);

    CREATE TABLE IF NOT EXISTS reward_cutover_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      cutoverAt TEXT,
      baselineLedgerId INTEGER,
      baselineBalancesJson TEXT,
      status TEXT NOT NULL,
      driftReportJson TEXT,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_login_limits (
      scope TEXT NOT NULL,
      identityHash TEXT NOT NULL,
      windowStartedAt TEXT NOT NULL,
      failureCount INTEGER NOT NULL,
      blockedUntil TEXT,
      updatedAt TEXT NOT NULL,
      PRIMARY KEY (scope, identityHash)
    );

    CREATE TABLE IF NOT EXISTS device_change_cursors (
      deviceId TEXT PRIMARY KEY,
      protocolVersion INTEGER NOT NULL,
      lastAttemptId INTEGER NOT NULL DEFAULT 0,
      lastTombstoneId INTEGER NOT NULL DEFAULT 0,
      lastTaskChangeId INTEGER NOT NULL DEFAULT 0,
      lastRemediationChangeId INTEGER NOT NULL DEFAULT 0,
      lastSeenAt TEXT NOT NULL,
      resetRequired INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS server_change_log (
      changeId INTEGER PRIMARY KEY AUTOINCREMENT,
      stream TEXT NOT NULL,
      entityType TEXT NOT NULL,
      entityId TEXT NOT NULL,
      operation TEXT NOT NULL,
      payloadJson TEXT,
      createdAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_server_change_log_stream_id
      ON server_change_log(stream, changeId);
  `);

  connection.prepare(`
    INSERT OR IGNORE INTO reward_cutover_state (id, status, updatedAt)
    VALUES (1, 'not_started', ?)
  `).run(new Date().toISOString());

  // Migrate the only legacy credential while the schema migration lock is
  // held. Plaintext is deleted in the same transaction and the auth version is
  // bumped so deterministic legacy parent cookies stop working immediately.
  const legacyPassword = connection.prepare(`
    SELECT value FROM parent_settings WHERE key = 'parent_password'
  `).get() as { value: string } | undefined;
  if (legacyPassword?.value) {
    const now = new Date().toISOString();
    connection.prepare(`
      INSERT INTO parent_settings (key, value, updatedAt) VALUES ('parent_password_hash', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
    `).run(hashSecret(legacyPassword.value), now);
    connection.prepare(`
      INSERT INTO parent_settings (key, value, updatedAt) VALUES ('parent_auth_version', '2', ?)
      ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(parent_settings.value AS INTEGER) + 1 AS TEXT), updatedAt = excluded.updatedAt
    `).run(now);
    connection.prepare("DELETE FROM parent_settings WHERE key = 'parent_password'").run();
  }
}

export const migration: Migration = {
  id: 2,
  name: 'offline_protocol_v2_foundation',
  checksumSource: 'offline_protocol_v2_foundation:v1:2026-07-12',
  up: applyProtocolV2Schema
};
