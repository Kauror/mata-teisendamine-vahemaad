import { parentKorrutusmangHandlers } from '@/lib/server/korrutusmang/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// The parent's Korrutusmäng section: settings, lifting today's cap, progress.
export const GET = parentKorrutusmangHandlers.overview.GET;
export const POST = parentKorrutusmangHandlers.overview.POST;
