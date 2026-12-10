import { NextResponse } from 'next/server';
import { withParent } from '@/lib/server/http/parentGuard';
import { getWeeklyDigest } from '@/lib/weeklyDigest';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async () => {
  return NextResponse.json(getWeeklyDigest());
});
