import { NextResponse } from 'next/server';
import { withParent } from '@/lib/server/http/parentGuard';
import { clientErrorSummary } from '@/lib/server/clientErrors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Browser errors on the family's phones in the last 7 days, for the parent's
// Today view (audit 19.12 C3).
export const GET = withParent(async () => {
  return NextResponse.json(clientErrorSummary());
});
