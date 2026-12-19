import { punktidHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Punktid: one game, or "nothing new" when ?since= is current.
export const GET = punktidHandlers.game.GET;
