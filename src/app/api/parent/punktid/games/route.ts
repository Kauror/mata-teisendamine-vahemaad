import { punktidHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Punktid: challenge a family member; the game starts at once.
export const POST = punktidHandlers.start.POST;
