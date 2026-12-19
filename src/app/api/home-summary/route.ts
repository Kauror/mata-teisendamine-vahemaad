import { NextRequest, NextResponse } from 'next/server';
import { getDailyStandings } from '@/lib/leaderboard';
import { getActiveLearningStreak } from '@/lib/learningPoints';
import { ensureMonthlyPrizeAwarded, getMonthlyTrophies } from '@/lib/monthlyCompetition';
import { settleStreakFreezes } from '@/lib/streakFreeze';
import { getBalance, todayDateString, type Learner } from '@/lib/tasks';
import { queryHistoryRows } from '@/lib/server/historyRows';
import { queryLearningActivity } from '@/lib/server/learningActivity';
import { homeCompetition } from '@/lib/server/kaardimang/competition';
import { daysLeftEt } from '@/lib/kaardimang/competition';
import { parentDecisionCount } from '@/lib/server/parentPending';
import { isPeekingRequest } from '@/lib/server/peekRequest';
import { LEARNERS } from '@/lib/shared/types';
import { ensureTeamGoalAwarded, getTeamGoal } from '@/lib/teamGoal';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const RECENT_PER_CHILD = 3;

// Everything the home page shows, in one request (audit WEB-04/05/15,
// SRV-10/11). It used to take five: two history pages, the whole leaderboard
// for one row, and two child dashboards that also created task instances and
// derived achievements the home page never shows.
//
// The numbers come from the same functions as those endpoints, so they match:
// - the monthly prize is settled first, because it credits stars (balance);
// - a held freeze is spent on a missed day before the streak is read, as on
//   /api/child-dashboard, so a saved streak never shows as broken;
// - today's standings are the stored daily_leaderboard row, as /api/leaderboard
//   (with its backfill), but only today's row is read;
// - recent attempts are /api/history rows with its learner rule;
// - latestActivity is the newest star-free English or Loodusõpetus work
//   (/api/learning-activity), so "Viimati" also shows practice and reading.
//
// Peek mode is read-only for the children's data, as on /api/child-dashboard
// (C3b, audit 4.12): a parent's request settles neither the monthly prize nor a
// held streak freeze. Both are idempotent and happen on a child's next visit.
export async function GET(req: NextRequest) {
  const today = todayDateString();
  const standings = getDailyStandings(today);
  const peeking = await isPeekingRequest(req);
  if (!peeking) ensureMonthlyPrizeAwarded(today);
  // The sibling team goal pays before the balances are read, like the monthly prize.
  if (!peeking) ensureTeamGoalAwarded(today);

  const children = {} as Record<Learner, { streak: number; balance: number; trophies: number; recent: unknown[]; latestActivity: unknown }>;
  for (const learner of LEARNERS) {
    if (!peeking) settleStreakFreezes(learner, today);
    children[learner] = {
      streak: getActiveLearningStreak(learner, today),
      balance: getBalance(learner),
      trophies: getMonthlyTrophies(learner, today),
      recent: await queryHistoryRows({ learner, limit: RECENT_PER_CHILD }),
      latestActivity: queryLearningActivity({ learner, limit: 1 })[0] ?? null
    };
  }

  // The Kaardimäng competition table (open, or ended in the last week).
  const competition = homeCompetition(today);
  const kaardimang = competition ? {
    title: competition.title,
    status: competition.status,
    endDate: competition.endDate,
    daysLeftEt: competition.status === 'active' ? daysLeftEt(today, competition.endDate) : null,
    standings: competition.standings
  } : null;

  // Only the number of decisions waiting for the parent (the link to the
  // parent area shows it); nothing about what they are.
  return NextResponse.json({ today: standings, children, kaardimang, teamGoal: getTeamGoal(today), parentPending: parentDecisionCount() });
}
