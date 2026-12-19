// After a child finishes something, check whether one of their finite sets is
// running out (lib/server/contentRunway.ts). Called from the one attempts
// INSERT (server/attempts/attemptRow.ts), which every exercise, game round,
// words test and textbook test goes through. Kept free of imports so the
// attempt writer does not pull in the content banks: the check is loaded on
// first use, after the current request's database work, and never fails or
// slows what the child just did. Production only, like the other push jobs.

const DEBOUNCE_MS = 5_000;
const pending = new Map<string, ReturnType<typeof setTimeout>>();

export function scheduleContentRunwayCheck(learner: string | null | undefined) {
  if (learner !== 'kiur' && learner !== 'kirsi') return;
  if (process.env.NODE_ENV !== 'production') return;
  if (process.env.PUSH_NOTIFICATIONS?.trim().toLowerCase() === 'off') return;
  if (pending.has(learner)) return;
  const timer = setTimeout(() => {
    pending.delete(learner);
    import('@/lib/server/contentRunway')
      .then((module) => module.checkContentRunway(learner))
      .catch((error: unknown) => console.error(`Content runway check failed: ${error instanceof Error ? error.message : String(error)}`));
  }, DEBOUNCE_MS);
  timer.unref?.();
  pending.set(learner, timer);
}
