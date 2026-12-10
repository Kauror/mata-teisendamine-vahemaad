import { NextResponse } from 'next/server';
import { withParent } from '@/lib/server/http/parentGuard';
import { timetableSyncStatus } from '@/lib/server/timetableSync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// The automatic EduPage timetable check, for the parent's Today view: whether
// it is on and whether the last check failed (code review 5.12).
export const GET = withParent(async () => {
  return NextResponse.json(timetableSyncStatus());
});
