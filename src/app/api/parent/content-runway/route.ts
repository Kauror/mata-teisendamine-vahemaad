import { NextResponse } from 'next/server';
import { withParent } from '@/lib/server/http/parentGuard';
import { contentRunwaySummary } from '@/lib/server/contentRunway';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// The finite sets (Korrutusmäng worlds, units, reading questions) that are
// running low or out, for the parent's Today view (lib/contentRunway.ts).
export const GET = withParent(async () => {
  return NextResponse.json(contentRunwaySummary());
});
