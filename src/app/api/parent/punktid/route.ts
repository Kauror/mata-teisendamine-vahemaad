import { punktidHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Punktid dashboard for the seat the parent area sits in (lib/server/punktid).
export const GET = punktidHandlers.dashboard.GET;
