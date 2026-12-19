// Runs once when the Next.js server starts. Background jobs that need the
// database live here, in the same process that serves the app, so they use the
// verified connection (scripts/verified-start.ts sets DATABASE_STARTUP_VERIFIED
// only for this process). `next dev` and tests never start them.
// The NEXT_RUNTIME check must wrap the import directly, so the edge build
// (middleware) drops the Node-only code.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.NODE_ENV === 'production' && process.env.DATABASE_STARTUP_VERIFIED === '1') {
      const { startPracticeReminderLoop } = await import('@/lib/server/push/practiceReminderLoop');
      startPracticeReminderLoop();
      const { startPracticeHistoryRetentionLoop } = await import('@/lib/server/practiceHistoryRetention');
      startPracticeHistoryRetentionLoop();
    }
  }
}
