import { punktidHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Punktid: a dot, a pass or a surrender. The server is the referee.
export const POST = punktidHandlers.move.POST;
