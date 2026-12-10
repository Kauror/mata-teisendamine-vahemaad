import { NextResponse } from 'next/server';
import { withParent } from '@/lib/server/http/parentGuard';
import { parentSchoolOverview } from '@/lib/schoolFeed';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async () => {
  return NextResponse.json(parentSchoolOverview());
});
