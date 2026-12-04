import { NextRequest, NextResponse } from 'next/server';
import { assertDeviceMayActAs } from '@/lib/server/deviceAccess';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorMessage } from '@/lib/server/http/requestValidation';
import { Learner } from '@/lib/tasks';
import { giftPoints } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseLearner(value: unknown): Learner | null {
  return value === 'kiur' || value === 'kirsi' ? value : null;
}

export async function POST(req: NextRequest) {
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const body = jsonBody;
    const from = parseLearner(body.from);
    const to = parseLearner(body.to);
    const amount = Number(body.amount);
    // The retry key (audit 4.12 #14). Optional for clients from before it; when
    // present it must be a UUID so it cannot collide by accident.
    const clientGiftId = body.clientGiftId == null ? null : String(body.clientGiftId);
    if (!from || !to) return NextResponse.json({ message: 'Vale laps.' }, { status: 400 });
    if (clientGiftId !== null && !UUID.test(clientGiftId)) return NextResponse.json({ message: 'Vale kingitus.' }, { status: 400 });
    const deviceDenied = await assertDeviceMayActAs(req, from);
    if (deviceDenied) return deviceDenied;
    return NextResponse.json(giftPoints(from, to, amount, clientGiftId));
  } catch (error) {
    return NextResponse.json({ message: publicErrorMessage(error, 'Kinkimine ebaõnnestus.') }, { status: 409 });
  }
}
