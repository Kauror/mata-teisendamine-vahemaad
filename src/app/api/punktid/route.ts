import { childPunktidHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Punktid dashboard for a child's own seat (lib/server/punktid/http.ts).
export const GET = childPunktidHandlers.dashboard.GET;
