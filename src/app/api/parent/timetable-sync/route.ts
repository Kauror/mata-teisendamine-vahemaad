import { NextResponse } from 'next/server';
import { hasParentSession } from '@/lib/parentAuth';
import { timetableSyncStatus } from '@/lib/server/timetableSync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// The automatic EduPage timetable check, for the parent's Today view: whether
// it is on and whether the last check failed (code review 5.12).
export async function GET() {
  if (!await hasParentSession()) return NextResponse.json({ message: 'Ligipääs puudub.' }, { status: 401 });
  return NextResponse.json(timetableSyncStatus());
}
