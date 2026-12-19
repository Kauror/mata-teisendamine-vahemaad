import db from '@/lib/db';
import { addAppDays, startOfAppWeek, todayDateString } from '@/lib/appDate';
import { getDailyStandings } from '@/lib/leaderboard';
import { formatDayMonth } from '@/lib/schoolTimetable';
import { schoolHolidayInWeek, type SchoolHoliday } from '@/lib/schoolHoliday';
import { nowIso, type Learner } from '@/lib/tasks';
import { LEARNERS } from '@/lib/shared/types';

// Sibling team goal (KO, 19.12): a weekly goal Kiur and Kirsi reach together,
// next to the monthly cup, which is only a contest. "Together N exercises this
// week, each at least M": the minimum keeps one child from carrying the other.
// The count is the same as the daily cup's (daily_leaderboard), so a held or
// failed attempt does not count here either. Reached → both children get the
// reward once, the moment a page notices; a school-holiday week pays double.

const SETTINGS_KEY = 'team_goal';

export type TeamGoalSettings = {
  enabled: boolean;
  target: number; // exercises together, Monday to Sunday
  minEach: number; // exercises each child must do at least
  rewardStars: number; // stars to each child
  holidayDouble: boolean; // a week touching a school break pays twice the stars
};

export const DEFAULT_TEAM_GOAL: TeamGoalSettings = { enabled: true, target: 20, minEach: 5, rewardStars: 2, holidayDouble: true };

export const TEAM_GOAL_LIMITS = {
  target: { min: 2, max: 500 },
  minEach: { min: 0, max: 250 },
  rewardStars: { min: 0, max: 100 }
} as const;

export type TeamGoalView = {
  enabled: boolean;
  weekStart: string;
  weekEnd: string;
  // "21.12–27.12", for the card.
  weekRange: string;
  counts: Record<Learner, number>;
  total: number;
  target: number;
  minEach: number;
  rewardStars: number; // what this week pays each child, holiday double included
  holiday: SchoolHoliday | null;
  doubled: boolean; // a holiday week whose reward is twice the usual
  reached: boolean;
  awarded: boolean;
};

export function getTeamGoalSettings(): TeamGoalSettings {
  const row = db.prepare('SELECT value FROM parent_settings WHERE key = ?').get(SETTINGS_KEY) as { value: string } | undefined;
  if (!row) return { ...DEFAULT_TEAM_GOAL };
  try {
    const parsed = JSON.parse(row.value) as Partial<TeamGoalSettings>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_TEAM_GOAL.enabled,
      target: Number.isFinite(parsed.target) ? Number(parsed.target) : DEFAULT_TEAM_GOAL.target,
      minEach: Number.isFinite(parsed.minEach) ? Number(parsed.minEach) : DEFAULT_TEAM_GOAL.minEach,
      rewardStars: Number.isFinite(parsed.rewardStars) ? Number(parsed.rewardStars) : DEFAULT_TEAM_GOAL.rewardStars,
      holidayDouble: typeof parsed.holidayDouble === 'boolean' ? parsed.holidayDouble : DEFAULT_TEAM_GOAL.holidayDouble
    };
  } catch {
    return { ...DEFAULT_TEAM_GOAL };
  }
}

function inRange(value: unknown, { min, max }: { min: number; max: number }, message: string, integer: boolean) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) throw new Error(message);
  return integer ? number : Math.round(number * 10) / 10;
}

export function setTeamGoalSettings(input: Partial<Record<keyof TeamGoalSettings, unknown>>): TeamGoalSettings {
  const current = getTeamGoalSettings();
  const next: TeamGoalSettings = {
    enabled: input.enabled === undefined ? current.enabled : Boolean(input.enabled),
    target: input.target === undefined ? current.target : inRange(input.target, TEAM_GOAL_LIMITS.target, `Ühine eesmärk peab olema ${TEAM_GOAL_LIMITS.target.min}–${TEAM_GOAL_LIMITS.target.max} harjutust.`, true),
    minEach: input.minEach === undefined ? current.minEach : inRange(input.minEach, TEAM_GOAL_LIMITS.minEach, `Kummagi miinimum peab olema ${TEAM_GOAL_LIMITS.minEach.min}–${TEAM_GOAL_LIMITS.minEach.max} harjutust.`, true),
    rewardStars: input.rewardStars === undefined ? current.rewardStars : inRange(input.rewardStars, TEAM_GOAL_LIMITS.rewardStars, `Auhind peab olema ${TEAM_GOAL_LIMITS.rewardStars.min}–${TEAM_GOAL_LIMITS.rewardStars.max} tähte.`, false),
    holidayDouble: input.holidayDouble === undefined ? current.holidayDouble : Boolean(input.holidayDouble)
  };
  if (next.minEach * 2 > next.target) throw new Error('Kummagi miinimum võib olla kõige rohkem pool ühisest eesmärgist.');
  db.prepare(`
    INSERT INTO parent_settings (key, value, updatedAt) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
  `).run(SETTINGS_KEY, JSON.stringify(next), nowIso());
  return next;
}

function weekCounts(weekStart: string): Record<Learner, number> {
  // getDailyStandings runs the leaderboard's one-time backfill on a fresh database.
  getDailyStandings(weekStart);
  const row = db.prepare(`
    SELECT COALESCE(SUM(kiurCount), 0) AS kiur, COALESCE(SUM(kirsiCount), 0) AS kirsi
    FROM daily_leaderboard WHERE date >= ? AND date <= ?
  `).get(weekStart, addAppDays(weekStart, 6)) as { kiur: number; kirsi: number };
  return { kiur: row.kiur, kirsi: row.kirsi };
}

function isReached(counts: Record<Learner, number>, settings: TeamGoalSettings) {
  return counts.kiur + counts.kirsi >= settings.target && LEARNERS.every((learner) => counts[learner] >= settings.minEach);
}

export function weekReward(settings: TeamGoalSettings, holiday: SchoolHoliday | null) {
  return holiday && settings.holidayDouble ? settings.rewardStars * 2 : settings.rewardStars;
}

function awardedRow(weekStart: string) {
  return db.prepare('SELECT rewardStars, target, minEach FROM team_goal_awards WHERE weekStart = ?').get(weekStart) as { rewardStars: number; target: number; minEach: number } | undefined;
}

// Pays the team goal for this week and last week (a goal reached late on
// Sunday is still paid on Monday), each at most once. Idempotent: the week is
// the awards table's key and the check is repeated inside the transaction.
export function ensureTeamGoalAwarded(today = todayDateString()) {
  const settings = getTeamGoalSettings();
  if (!settings.enabled) return;
  const thisWeek = startOfAppWeek(today);
  for (const weekStart of [addAppDays(thisWeek, -7), thisWeek]) {
    if (awardedRow(weekStart)) continue;
    const counts = weekCounts(weekStart);
    if (!isReached(counts, settings)) continue;
    const holiday = schoolHolidayInWeek(weekStart);
    const stars = weekReward(settings, holiday);
    const createdAt = nowIso();
    db.transaction(() => {
      const inserted = db.prepare(`
        INSERT OR IGNORE INTO team_goal_awards (weekStart, kiurCount, kirsiCount, target, minEach, rewardStars, holiday, createdAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(weekStart, counts.kiur, counts.kirsi, settings.target, settings.minEach, stars, holiday?.name ?? null, createdAt);
      if (inserted.changes === 0 || stars <= 0) return;
      const description = `Ühine eesmärk täidetud (${formatDayMonth(weekStart)}–${formatDayMonth(addAppDays(weekStart, 6))})`;
      for (const learner of LEARNERS) {
        db.prepare(`
          INSERT INTO point_ledger (learner, amount, source, sourceId, description, createdAt, metadataJson)
          VALUES (?, ?, 'team_goal', NULL, ?, ?, ?)
        `).run(learner, stars, description, createdAt, JSON.stringify({ weekStart, counts, holiday: holiday?.name ?? null }));
      }
    })();
  }
}

// This week's goal, for the home page, the child pages and the parent.
export function getTeamGoal(today = todayDateString()): TeamGoalView {
  const settings = getTeamGoalSettings();
  const weekStart = startOfAppWeek(today);
  const weekEnd = addAppDays(weekStart, 6);
  const counts = weekCounts(weekStart);
  const holiday = schoolHolidayInWeek(weekStart);
  const award = awardedRow(weekStart);
  // Once paid, the card keeps showing the goal it was paid for, even if the
  // parent changes the numbers later in the week.
  const target = award?.target ?? settings.target;
  const minEach = award?.minEach ?? settings.minEach;
  return {
    enabled: settings.enabled,
    weekStart,
    weekEnd,
    weekRange: `${formatDayMonth(weekStart)}–${formatDayMonth(weekEnd)}`,
    counts,
    total: counts.kiur + counts.kirsi,
    target,
    minEach,
    rewardStars: award?.rewardStars ?? weekReward(settings, holiday),
    holiday,
    doubled: award ? Boolean(holiday) && award.rewardStars > settings.rewardStars : Boolean(holiday) && settings.holidayDouble && settings.rewardStars > 0,
    reached: Boolean(award) || isReached(counts, { ...settings, target, minEach }),
    awarded: Boolean(award)
  };
}
