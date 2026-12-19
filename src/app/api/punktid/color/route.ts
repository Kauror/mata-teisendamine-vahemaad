import { childPunktidHandlers } from '@/lib/server/punktid/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// A child picks the colour of their dots.
export const POST = childPunktidHandlers.color.POST;
