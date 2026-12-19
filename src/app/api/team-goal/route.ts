import { NextRequest, NextResponse } from 'next/server';
import { ensureTeamGoalAwarded, getTeamGoal } from '@/lib/teamGoal';
import { isPeekingRequest } from '@/lib/server/peekRequest';
import { todayDateString } from '@/lib/tasks';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// This week's sibling team goal, for the child pages. A child's visit pays a
// reached goal; a peeking parent's only reads, as on /api/home-summary.
export async function GET(req: NextRequest) {
  const today = todayDateString();
  if (!(await isPeekingRequest(req))) ensureTeamGoalAwarded(today);
  return NextResponse.json(getTeamGoal(today));
}
