import { NextRequest, NextResponse } from 'next/server';
import { withParent } from '@/lib/server/http/parentGuard';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { readDeviceBinding, readDeviceToken } from '@/lib/server/deviceAccess';
import { listDevices } from '@/lib/server/deviceRegistry';
import { addSubscription, deviceIdsWithNotifications, parseSubscription, removeSubscription } from '@/lib/server/push/store';
import { sendPush, vapidKeys } from '@/lib/server/push/send';
import { CHILD_PROFILES } from '@/lib/profiles';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Phone notifications for this device (src/lib/server/push). The parent,
// signed in on the device, switches them on after binding it under
// "See seade": a child's phone then gets that child's 17:00 practice
// reminder, a parent device the "waiting for your decision" notices.
// GET  → { publicKey, thisDevice, binding, devicesWithNotifications }
// POST { subscribe: PushSubscriptionJSON } | { unsubscribe: endpoint } | { test: true }

async function thisDevice(req: NextRequest) {
  const token = await readDeviceToken(req);
  const binding = await readDeviceBinding(req);
  const deviceId = binding && token?.deviceId && listDevices().some((d) => d.id === token.deviceId) ? token.deviceId : null;
  return { binding, deviceId };
}

async function state(req: NextRequest) {
  const { binding, deviceId } = await thisDevice(req);
  return { publicKey: vapidKeys().publicKey, thisDevice: deviceId, binding, devicesWithNotifications: deviceIdsWithNotifications() };
}

export const GET = withParent(async (req: NextRequest) => {
  return NextResponse.json(await state(req), { headers: { 'Cache-Control': 'no-store' } });
});

export const POST = withParent(async (req: NextRequest) => {
  const body = await readJsonObjectRequest(req);
  if (body instanceof NextResponse) return body;

  if (typeof body.unsubscribe === 'string') {
    removeSubscription(body.unsubscribe);
    return NextResponse.json(await state(req));
  }

  const { binding, deviceId } = await thisDevice(req);
  if (!binding || !deviceId) {
    return NextResponse.json({ message: 'Seo see seade enne teavituste sisselülitamist (Kiuri, Kirsi või vanema seade).' }, { status: 409 });
  }

  if (Object.prototype.hasOwnProperty.call(body, 'subscribe')) {
    const subscription = parseSubscription(body.subscribe);
    if (!subscription) return NextResponse.json({ message: 'Telefon ei andnud teavituste jaoks sobivat aadressi.' }, { status: 400 });
    addSubscription({ ...subscription, deviceId });
    return NextResponse.json(await state(req));
  }

  if (body.test === true) {
    const who = binding === 'both' ? 'Vanema teated' : `${CHILD_PROFILES[binding].genitive} meeldetuletused`;
    const result = await sendPush({ deviceId }, {
      title: 'Harjutaja teavitused töötavad 🎉',
      body: `${who} jõuavad nüüd sellesse seadmesse.`,
      url: binding === 'both' ? '/vanem' : `/${binding}`,
      tag: 'push-test'
    });
    if (result.sent === 0) return NextResponse.json({ message: 'Proovi-teavitust ei saanud saata. Lülita teavitused uuesti sisse.' }, { status: 502 });
    return NextResponse.json(await state(req));
  }

  return NextResponse.json({ message: 'Vale päring.' }, { status: 400 });
});
