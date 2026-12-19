import db from '@/lib/db';
import { listDevices, type DeviceEntry } from '@/lib/server/deviceRegistry';
import type { ChildLearner } from '@/lib/auth/deviceBinding';

// Phone notifications (Web Push). A subscription belongs to one bound device
// (src/lib/server/deviceRegistry.ts) and who it reaches follows that device's
// binding at send time:
//   - a phone bound to Kiur or Kirsi gets that child's practice reminder;
//   - a parent device ("Vanema seade", binding 'both') gets the parent's
//     "waiting for your decision" notices.
// So when the parent re-binds or removes a device, its notifications follow
// without anything else to update. A subscription whose device is no longer
// listed is never sent to, and is dropped on the next write.
// One JSON row in parent_settings, like the device list: no migration.

const SUBSCRIPTIONS_KEY = 'push_subscriptions';
const MAX_PER_DEVICE = 3;

export type PushSubscriptionEntry = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceId: string;
  createdAt: string;
};

function isEntry(value: unknown): value is PushSubscriptionEntry {
  const v = value as PushSubscriptionEntry;
  return Boolean(v) && typeof v.endpoint === 'string' && typeof v.deviceId === 'string' && typeof v.createdAt === 'string'
    && Boolean(v.keys) && typeof v.keys.p256dh === 'string' && typeof v.keys.auth === 'string';
}

export function listSubscriptions(): PushSubscriptionEntry[] {
  const row = db.prepare('SELECT value FROM parent_settings WHERE key = ?').get(SUBSCRIPTIONS_KEY) as { value: string } | undefined;
  if (!row) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

function save(entries: PushSubscriptionEntry[]) {
  db.prepare(`
    INSERT INTO parent_settings (key, value, updatedAt) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
  `).run(SUBSCRIPTIONS_KEY, JSON.stringify(entries), new Date().toISOString());
}

// Only https push-service URLs with the two keys a browser hands out.
// The browsers' own push services. A subscription is only ever created by the
// browser, so its endpoint is on one of these; anything else is a forged
// request trying to make the server POST to an address of its choosing
// (security audit 19.12, finding 6).
const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge on Android, Samsung Internet
  'android.googleapis.com',
  'push.services.mozilla.com', // Firefox
  'push.apple.com', // Safari, iPhone home-screen apps
  'notify.windows.com' // Edge on Windows
];

export function isPushServiceHost(hostname: string) {
  const host = hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

export function parseSubscription(value: unknown): Omit<PushSubscriptionEntry, 'deviceId' | 'createdAt'> | null {
  const v = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!v || typeof v.endpoint !== 'string' || v.endpoint.length > 2048) return null;
  let url: URL;
  try { url = new URL(v.endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password || !isPushServiceHost(url.hostname)) return null;
  const p256dh = v.keys?.p256dh;
  const auth = v.keys?.auth;
  const b64 = /^[A-Za-z0-9_-]+=*$/;
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || !b64.test(p256dh) || !b64.test(auth) || p256dh.length > 200 || auth.length > 100) return null;
  return { endpoint: v.endpoint, keys: { p256dh, auth } };
}

function listedOnly(entries: PushSubscriptionEntry[], devices: DeviceEntry[]) {
  const ids = new Set(devices.map((d) => d.id));
  return entries.filter((e) => ids.has(e.deviceId));
}

export function addSubscription(input: Omit<PushSubscriptionEntry, 'createdAt'>, now = new Date()) {
  const devices = listDevices();
  const entries = listedOnly(listSubscriptions(), devices).filter((e) => e.endpoint !== input.endpoint);
  const mine = entries.filter((e) => e.deviceId === input.deviceId);
  // A phone that re-subscribes keeps only its newest few endpoints.
  const drop = new Set(mine.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(MAX_PER_DEVICE - 1).map((e) => e.endpoint));
  save([...entries.filter((e) => !drop.has(e.endpoint)), { ...input, createdAt: now.toISOString() }]);
}

export function removeSubscription(endpoint: string) {
  const entries = listSubscriptions();
  const left = entries.filter((e) => e.endpoint !== endpoint);
  if (left.length !== entries.length) save(left);
}

export function removeDeviceSubscriptions(deviceId: string) {
  const entries = listSubscriptions();
  const left = entries.filter((e) => e.deviceId !== deviceId);
  if (left.length !== entries.length) save(left);
}

export function deviceIdsWithNotifications(): string[] {
  return [...new Set(listedOnly(listSubscriptions(), listDevices()).map((e) => e.deviceId))];
}

export type PushAudience = ChildLearner | 'parent' | { deviceId: string };

// The subscriptions that reach this audience now: a child's own phones only
// (never a parent device bound to both), or every parent device.
export function subscriptionsFor(audience: PushAudience): PushSubscriptionEntry[] {
  const devices = listDevices();
  const wanted = new Set(devices.filter((d) => {
    if (typeof audience === 'object') return d.id === audience.deviceId;
    if (audience === 'parent') return d.binding === 'both';
    return d.binding === audience;
  }).map((d) => d.id));
  return listSubscriptions().filter((e) => wanted.has(e.deviceId));
}
