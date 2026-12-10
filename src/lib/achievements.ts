import db from '@/lib/db';
import { childExerciseCards } from '@/lib/childExerciseCards';
import { getCompletedExerciseIdsToday } from '@/lib/exerciseCompletion';
import { DAILY_EXERCISE_LIMIT, getActiveLearningExercises, getLearningExerciseCatalog } from '@/lib/learningExercises';
import { getLearningDaysThisWeek } from '@/lib/learningPoints';
import { historyLearnerClause } from '@/lib/server/historyLearnerFilter';
import { isoToAppDate, startOfAppWeek } from '@/lib/appDate';
import { appDayTextBracket, notDatePrefixed } from '@/lib/appDayWindow';
import { todayDateString, type Learner } from '@/lib/tasks';

export type Achievement = {
  id: string;
  kind: 'exercise_milestone' | 'daily' | 'weekly';
  title: string;
  emoji: string;
  description: string;
  unlocked: boolean;
  current: number;
  target: number;
  tooltipCount: number;
};

// How many exercise sessions the child has completed: in all, today and this
// week. Each attempt row is one finished exercise. The learner filter runs in
// SQL — historyLearnerClause is the SQL twin of isKirsiAttempt, so legacy rows
// without a learner are still assigned by category. The total is a COUNT, and
// only this week's rows are read (through the createdAt index, bracketed as in
// appDayWindow.ts, with the exact app-day check in JS), instead of every
// attempt the child ever made on each dashboard read.
export function learnerAttemptCounts(learner: Learner, today: string) {
  const filter = historyLearnerClause(learner, 'a');
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM attempts a WHERE ${filter.sql}`).get(...filter.params) as { n: number }).n;
  const weekStart = startOfAppWeek(today);
  const bracket = appDayTextBracket(weekStart, today);
  const recent = db.prepare(`
    SELECT a.createdAt FROM attempts a
    WHERE ${filter.sql} AND ((a.createdAt >= ? AND a.createdAt < ?) OR ${notDatePrefixed('a.createdAt')})
  `).all(...filter.params, bracket.fromInclusive, bracket.toExclusive) as Array<{ createdAt: string }>;
  let exercisesToday = 0;
  let exercisesThisWeek = 0;
  for (const attempt of recent) {
    const date = isoToAppDate(attempt.createdAt);
    if (date === null || date < weekStart || date > today) continue;
    exercisesThisWeek += 1;
    if (date === today) exercisesToday += 1;
  }
  return { total, today: exercisesToday, thisWeek: exercisesThisWeek };
}

const PERFECT_WEEK_DAYS = 7;
export const EXERCISE_MILESTONES = [...Array.from({ length: 19 }, (_, index) => (index + 1) * 50), 999] as const;

export function latestExerciseMilestone(exercises: number) {
  return EXERCISE_MILESTONES.filter((milestone) => exercises >= milestone).at(-1) ?? null;
}

function completedExercisesToday(learner: Learner) {
  const exercises = childExerciseCards(learner, getActiveLearningExercises(learner), getLearningExerciseCatalog());
  return Math.min(getCompletedExerciseIdsToday(learner, exercises).size, DAILY_EXERCISE_LIMIT);
}

// Milestones are derived from history on each read rather than stored. Exercise
// milestones are cumulative, while the weekly achievement is current-week only.
//
// `studyDates` lets a caller that already read the child's study days (the
// dashboard route reads them for the streak too) hand them in instead of
// querying them again; the result is the same either way.
export function getAchievements(
  learner: Learner,
  today = todayDateString(),
  studyDates?: Set<string>
): Achievement[] {
  const counts = learnerAttemptCounts(learner, today);
  const exercises = counts.total;
  const exercisesToday = counts.today;
  const exercisesThisWeek = counts.thisWeek;
  const exerciseMilestone = latestExerciseMilestone(exercises);
  const nextExerciseMilestone = EXERCISE_MILESTONES.find((milestone) => milestone > exercises) ?? 999;
  const dailyExercises = completedExercisesToday(learner);
  const weeklyDays = getLearningDaysThisWeek(learner, today, studyDates);

  return [
    {
      id: `exercises-${exerciseMilestone ?? nextExerciseMilestone}`,
      kind: 'exercise_milestone',
      title: `${exerciseMilestone ?? nextExerciseMilestone} harjutust`,
      emoji: '🎯',
      description: `Lahenda kokku ${nextExerciseMilestone} harjutust`,
      unlocked: exerciseMilestone !== null,
      current: exerciseMilestone ?? exercises,
      target: exerciseMilestone ?? nextExerciseMilestone,
      tooltipCount: exercises
    },
    {
      id: 'daily-exercises',
      kind: 'daily',
      title: 'Täna',
      emoji: '✅',
      description: `Lahenda täna ${DAILY_EXERCISE_LIMIT} erinevat harjutust`,
      unlocked: dailyExercises >= DAILY_EXERCISE_LIMIT,
      current: dailyExercises,
      target: DAILY_EXERCISE_LIMIT,
      tooltipCount: exercisesToday
    },
    {
      id: 'perfect-week',
      kind: 'weekly',
      title: 'Täiuslik nädal',
      emoji: '🗓️',
      description: 'Harjuta sel nädalal 7 päeval',
      unlocked: weeklyDays >= PERFECT_WEEK_DAYS,
      current: weeklyDays,
      target: PERFECT_WEEK_DAYS,
      tooltipCount: exercisesThisWeek
    }
  ];
}
