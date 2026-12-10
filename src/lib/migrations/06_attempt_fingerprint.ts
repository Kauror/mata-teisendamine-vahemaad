import { addColumn, type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

function addAttemptFingerprint(connection: DatabaseConnection) {
  addColumn(connection, 'attempts', 'attemptFingerprint', 'TEXT');
  connection.exec('CREATE INDEX IF NOT EXISTS idx_attempts_fingerprint ON attempts(clientAttemptId, attemptFingerprint)');
}

export const migration: Migration = {
  id: 6,
  name: 'attempt_fingerprint',
  checksumSource: 'attempt_fingerprint:v1:2026-07-13',
  up: addAttemptFingerprint
};
