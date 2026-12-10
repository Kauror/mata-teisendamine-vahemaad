import { NextResponse } from 'next/server';
import { withParent } from '@/lib/server/http/parentGuard';
import { checkDatabaseReadiness } from '@/lib/server/database/readiness';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async () => {
  try {
    const db = (await import('@/lib/db')).default;
    checkDatabaseReadiness(db);
    return NextResponse.json({ ready: true });
  } catch (error) {
    console.error('Internal readiness check failed', error);
    return NextResponse.json({ ready: false }, { status: 503 });
  }
});
