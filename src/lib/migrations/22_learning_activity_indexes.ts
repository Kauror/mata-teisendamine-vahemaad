import { type Migration } from '@/lib/migrations/helpers';

export const migration: Migration = {
  id: 22,
  name: 'learning_activity_indexes',
  checksumSource: 'learning_activity_indexes:v1:2026-12-04',
  // Audit 4.12 #28: the learning-activity timeline (home "Viimati", history)
  // walks each source newest first by its own timestamp and stops after one
  // page, instead of reading and sorting every row of all five tables.
  up: (connection) => {
    connection.exec(`
      CREATE INDEX IF NOT EXISTS idx_english_vocab_sessions_activity_at ON english_vocab_sessions(COALESCE(completedAt, updatedAt));
      CREATE INDEX IF NOT EXISTS idx_textbook_practice_activity_at ON textbook_practice_sessions(COALESCE(completedAt, updatedAt));
      CREATE INDEX IF NOT EXISTS idx_textbook_test_activity_at ON textbook_test_sessions(submittedAt);
      CREATE INDEX IF NOT EXISTS idx_textbook_lesson_reads_activity_at ON textbook_lesson_reads(lastCompletedAt);
      CREATE INDEX IF NOT EXISTS idx_kaardimang_rounds_activity_at ON kaardimang_rounds(COALESCE(completedAt, updatedAt));
    `);
  }
};
