import { korrutusmangHandlers } from '@/lib/server/korrutusmang/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// A finished Korrutusmäng round: graded and saved by the server.
export const POST = korrutusmangHandlers.finish.POST;
