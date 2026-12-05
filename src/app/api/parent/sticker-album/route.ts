import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { parseLearner, publicErrorResponse } from '@/lib/server/http/responses';
import { hasParentSession } from '@/lib/parentAuth';
import { setStickerAlbumEnabled, stickerAlbumSwitches } from '@/lib/stickerAlbum';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Vanem → Pood: turns one child's Kleepsualbum on or off.
export async function POST(req: NextRequest) {
  if (!await hasParentSession()) return NextResponse.json({ message: 'Ligipääs puudub.' }, { status: 401 });
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const learner = parseLearner(jsonBody.learner);
    if (!learner || typeof jsonBody.enabled !== 'boolean') return NextResponse.json({ message: 'Vale muudatus.' }, { status: 400 });
    setStickerAlbumEnabled(learner, jsonBody.enabled);
    return NextResponse.json({ stickerAlbum: stickerAlbumSwitches() });
  } catch (error) {
    return publicErrorResponse(error, 'Albumi seadet ei saanud muuta.', 400);
  }
}
