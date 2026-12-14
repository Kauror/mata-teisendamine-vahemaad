import { NextRequest, NextResponse } from 'next/server';
import { assertDeviceMayActAs } from '@/lib/server/deviceAccess';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { parseLearner, publicErrorResponse } from '@/lib/server/http/responses';
import { giftSticker } from '@/lib/stickerAlbum';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Gives one owned sticker to the other child; costs the giver 1 star.
export async function POST(req: NextRequest) {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const body = jsonBody;
    const learner = parseLearner(body.learner);
    const stickerId = typeof body.stickerId === 'string' ? body.stickerId : '';
    const clientPurchaseId = body.clientPurchaseId == null ? null : String(body.clientPurchaseId);
    if (!learner || !stickerId) return NextResponse.json({ message: 'Vale kingitus.' }, { status: 400 });
    if (clientPurchaseId !== null && !UUID.test(clientPurchaseId)) return NextResponse.json({ message: 'Vale kingitus.' }, { status: 400 });
    const deviceDenied = await assertDeviceMayActAs(req, learner);
    if (deviceDenied) return deviceDenied;
    return NextResponse.json(giftSticker(learner, stickerId, clientPurchaseId));
  } catch (error) {
    return publicErrorResponse(error, 'Kinkimine ebaõnnestus.', 409);
  }
}
