import { NextResponse } from 'next/server';
import { logServerError } from '@/lib/server/errorLog';
import { withParent } from '@/lib/server/http/parentGuard';
import { deleteAttempt } from '@/lib/historyMaintenance';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const DELETE = withParent(async (_: Request, { params }: { params: Promise<{ id: string }> }) => {
  const attemptId = Number((await params).id);
  if (!Number.isInteger(attemptId)) {
    return NextResponse.json({ code: 'invalid_history_id', message: 'Vale tulemus.' }, { status: 400 });
  }
  try {
    if (deleteAttempt(attemptId) === 0) {
      return NextResponse.json({ code: 'history_not_found', message: 'Tulemust ei leitud.' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Parent history hide failed', error);
    void logServerError('Parent history hide', error);
    return NextResponse.json(
      { code: 'history_hide_failed', message: 'Tulemust ei saanud peita.' },
      { status: 500 }
    );
  }
});
