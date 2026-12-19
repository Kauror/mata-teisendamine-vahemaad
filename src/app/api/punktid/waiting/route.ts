import { punktidWaitingHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// The red dot on the child's Punktid button: games waiting for their move.
export const GET = punktidWaitingHandlers.child.GET;
