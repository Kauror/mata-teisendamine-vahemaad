import { NextResponse } from 'next/server';
import { logServerError } from '@/lib/server/errorLog';
import { withParent } from '@/lib/server/http/parentGuard';
import { deleteAllHistory } from '@/lib/historyMaintenance';
import { GET as getVisibleHistory } from '@/app/api/history/route';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withParent(async (request: Request) => {
  return getVisibleHistory(request);
});

export const DELETE = withParent(async () => {
  try {
    deleteAllHistory();
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Parent history hide-all failed', error);
    void logServerError('Parent history hide-all', error);
    return NextResponse.json(
      { code: 'history_hide_failed', message: 'Ajalugu ei saanud peita.' },
      { status: 500 }
    );
  }
});
