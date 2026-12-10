import { type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

function addAttemptStatsWindowIndex(connection: DatabaseConnection) {
  connection.exec('CREATE INDEX IF NOT EXISTS idx_attempts_created_at ON attempts(createdAt)');
}

export const migration: Migration = {
  id: 7,
  name: 'attempt_stats_window_index',
  checksumSource: 'attempt_stats_window_index:v1:2026-07-13',
  up: addAttemptStatsWindowIndex
};
