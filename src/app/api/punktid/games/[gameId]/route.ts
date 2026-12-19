import { childPunktidHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// One Punktid game, read from a child's seat.
export const GET = childPunktidHandlers.game.GET;
