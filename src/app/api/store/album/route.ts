import { NextRequest, NextResponse } from 'next/server';
import { getStickerAlbum } from '@/lib/stickerAlbum';
import { parseLearner } from '@/lib/server/http/responses';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const learner = parseLearner(req.nextUrl.searchParams.get('learner'));
  if (!learner) return NextResponse.json({ message: 'Vale laps.' }, { status: 400 });
  return NextResponse.json(getStickerAlbum(learner));
}
