import db from '@/lib/db';
import { APP_TIME_ZONE, todayDateString } from '@/lib/appDate';
import { parseReminderTime, practiceReminder, reminderDue } from '@/lib/practiceReminder';
import { learnerActiveOn } from '@/lib/server/push/activity';
import { sendPush } from '@/lib/server/push/send';
import type { ChildLearner } from '@/lib/auth/deviceBinding';

// Once a day, at PRACTICE_REMINDER_TIME (default 17:00 Tallinn), each child
// who has done nothing in Harjutaja today gets a nudge on their own phones.
// Started from src/instrumentation.ts when the production server boots. The day a
// child was last handled is kept in parent_settings, so a restart in the
// window does not send twice.

const LAST_RUN_KEY = 'practice_reminder_last';
const CHECK_EVERY_MS = 5 * 60 * 1000;
const LEARNERS: ChildLearner[] = ['kiur', 'kirsi'];

const minutesFormat = new Intl.DateTimeFormat('en-GB', { timeZone: APP_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function tallinnMinutes(now: Date) {
  const [h, m] = minutesFormat.format(now).split(':').map(Number);
  return h * 60 + m;
}

function lastRuns(): Partial<Record<ChildLearner, string>> {
  const row = db.prepare('SELECT value FROM parent_settings WHERE key = ?').get(LAST_RUN_KEY) as { value: string } | undefined;
  try { return row ? JSON.parse(row.value) as Partial<Record<ChildLearner, string>> : {}; } catch { return {}; }
}

function markRun(learner: ChildLearner, date: string) {
  const value = { ...lastRuns(), [learner]: date };
  db.prepare(`
    INSERT INTO parent_settings (key, value, updatedAt) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
  `).run(LAST_RUN_KEY, JSON.stringify(value), new Date().toISOString());
}

export type ReminderOutcome = { learner: ChildLearner; action: 'sent' | 'active' | 'already' | 'no-device'; sent?: number };

export async function runPracticeReminders(now = new Date(), reminderAt = parseReminderTime(process.env.PRACTICE_REMINDER_TIME)): Promise<ReminderOutcome[]> {
  if (reminderAt === null || !reminderDue(tallinnMinutes(now), reminderAt)) return [];
  const today = todayDateString();
  const done = lastRuns();
  const outcomes: ReminderOutcome[] = [];
  for (const learner of LEARNERS) {
    if (done[learner] === today) { outcomes.push({ learner, action: 'already' }); continue; }
    markRun(learner, today);
    if (learnerActiveOn(learner, today)) { outcomes.push({ learner, action: 'active' }); continue; }
    const message = practiceReminder(learner, today);
    const result = await sendPush(learner, message);
    outcomes.push({ learner, action: result.sent > 0 ? 'sent' : 'no-device', sent: result.sent });
  }
  return outcomes;
}

export function startPracticeReminderLoop() {
  if (parseReminderTime(process.env.PRACTICE_REMINDER_TIME) === null) return null;
  if (process.env.PUSH_NOTIFICATIONS?.trim().toLowerCase() === 'off') return null;
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    runPracticeReminders()
      .then((outcomes) => {
        for (const o of outcomes) if (o.action !== 'already') console.log(`Practice reminder ${o.learner}: ${o.action}${o.sent ? ` (${o.sent})` : ''}`);
      })
      .catch((error: unknown) => console.error(`Practice reminder: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => { running = false; });
  };
  const timer = setInterval(tick, CHECK_EVERY_MS);
  timer.unref?.();
  setTimeout(tick, 30_000).unref?.();
  return timer;
}
