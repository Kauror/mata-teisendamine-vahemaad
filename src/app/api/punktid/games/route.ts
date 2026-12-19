import { childPunktidHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Punktid: a child challenges a family member; the game starts at once.
export const POST = childPunktidHandlers.start.POST;
