import { korrutusmangHandlers } from '@/lib/server/korrutusmang/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Challenge the sibling to a duel, or answer their challenge.
export const POST = korrutusmangHandlers.duel.POST;
