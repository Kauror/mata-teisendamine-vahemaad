import { childPunktidHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// A child's move in a Punktid game.
export const POST = childPunktidHandlers.move.POST;
