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
      const { startContentRunwayLoop } = await import('@/lib/server/contentRunway');
      startContentRunwayLoop();
    }
  }
}

// Next.js calls this for every error a route handler, page or server action
// throws without handling (audit 19.12 C3): it goes to the day's error log
// next to the database too. Errors a route answers itself (serverErrorResponse)
// are logged there and never reach this hook, so nothing is written twice.
export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string }
) {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { logServerError } = await import('@/lib/server/errorLog');
      await logServerError('Next.js', error, { method: request.method, path: request.path.split('?')[0], route: context.routePath, routeType: context.routeType });
    } catch { /* logging never breaks a response */ }
  }
}
