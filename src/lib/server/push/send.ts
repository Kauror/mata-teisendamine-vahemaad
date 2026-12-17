import webpush from 'web-push';
import db from '@/lib/db';
import { removeSubscription, subscriptionsFor, type PushAudience } from '@/lib/server/push/store';

// Sends Web Push notifications. The VAPID key pair identifies this server to
// the phones' push services (Apple, Google, Mozilla). It comes from
// VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY when set, otherwise it is made once and
// kept in parent_settings, so a deploy needs no new configuration. Changing
// the keys silently invalidates every subscription: phones must switch
// notifications on again.

const VAPID_KEY = 'push_vapid_keys';

export type PushMessage = {
  title: string;
  body: string;
  url: string; // the page a tap opens
  tag?: string; // a newer notice with the same tag replaces the older one
};

type VapidKeys = { publicKey: string; privateKey: string };

export function vapidKeys(): VapidKeys {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) return { publicKey: envPublic, privateKey: envPrivate };
  const row = db.prepare('SELECT value FROM parent_settings WHERE key = ?').get(VAPID_KEY) as { value: string } | undefined;
  if (row) {
    try {
      const parsed = JSON.parse(row.value) as Partial<VapidKeys>;
      if (typeof parsed.publicKey === 'string' && typeof parsed.privateKey === 'string') return { publicKey: parsed.publicKey, privateKey: parsed.privateKey };
    } catch { /* made again below */ }
  }
  const keys = webpush.generateVAPIDKeys();
  // INSERT OR IGNORE: if another process made a pair first, use that one.
  db.prepare('INSERT OR IGNORE INTO parent_settings (key, value, updatedAt) VALUES (?, ?, ?)').run(VAPID_KEY, JSON.stringify(keys), new Date().toISOString());
  const stored = db.prepare('SELECT value FROM parent_settings WHERE key = ?').get(VAPID_KEY) as { value: string };
  return JSON.parse(stored.value) as VapidKeys;
}

// Apple refuses a VAPID subject that is not a real https URL or mailto.
function vapidSubject() {
  const configured = process.env.VAPID_SUBJECT?.trim() || process.env.APP_ORIGIN?.trim();
  if (configured && /^(https:\/\/|mailto:)/.test(configured)) return configured;
  return 'mailto:harjutaja@example.com';
}

export type SendResult = { sent: number; failed: number; removed: number };

export async function sendPush(audience: PushAudience, message: PushMessage): Promise<SendResult> {
  const targets = subscriptionsFor(audience);
  const result: SendResult = { sent: 0, failed: 0, removed: 0 };
  if (targets.length === 0) return result;
  const keys = vapidKeys();
  const payload = JSON.stringify(message);
  await Promise.all(targets.map(async (target) => {
    try {
      await webpush.sendNotification(
        { endpoint: target.endpoint, keys: target.keys },
        payload,
        { vapidDetails: { subject: vapidSubject(), publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 60 * 60 * 4, urgency: 'normal', timeout: 15_000 }
      );
      result.sent += 1;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      // 404/410: the phone unsubscribed or the app was removed. Forget it.
      if (status === 404 || status === 410) {
        removeSubscription(target.endpoint);
        result.removed += 1;
      } else {
        result.failed += 1;
        console.error(`Push to a ${typeof audience === 'string' ? audience : 'single'} device failed: ${status ?? ''} ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }));
  return result;
}

// Fire and forget, after the current request's database work: a push service
// being slow or down must never slow or fail what the child just did.
export function queuePush(audience: PushAudience, message: PushMessage) {
  if (process.env.PUSH_NOTIFICATIONS?.trim().toLowerCase() === 'off') return;
  setImmediate(() => {
    try {
      if (subscriptionsFor(audience).length === 0) return;
    } catch {
      return;
    }
    void sendPush(audience, message).catch((error: unknown) => console.error(`Push failed: ${error instanceof Error ? error.message : String(error)}`));
  });
}
