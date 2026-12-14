import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  DEVICE_BINDING_COOKIE,
  deviceMayActAs,
  redirectForBoundDevice,
  signDeviceBinding,
  verifyDeviceBindingToken,
  type DeviceBinding
} from '@/lib/auth/deviceBinding';
import { issueSession } from '@/lib/auth/session';
import { APP_ACCESS_COOKIE, PARENT_SESSION_COOKIE } from '@/lib/auth/constants';
import { setDeviceBindingRequired } from '@/lib/server/deviceAccess';
import { registerDevice, removeDevice } from '@/lib/server/deviceRegistry';
import { middleware } from '@/middleware';
import { POST as purchase } from '@/app/api/store/purchase/route';
import { POST as freeze } from '@/app/api/store/freeze/route';
import { POST as gift } from '@/app/api/store/gift/route';
import { POST as sticker } from '@/app/api/store/sticker/route';
import { POST as stickerGift } from '@/app/api/store/sticker-gift/route';
import { POST as complete } from '@/app/api/tasks/complete/route';
import { POST as remediationStart } from '@/app/api/remediation/route';
import { POST as remediationSubmit } from '@/app/api/remediation/[sessionId]/route';
import { POST as englishStart } from '@/app/api/english/sessions/route';
import { POST as englishAction } from '@/app/api/english/sessions/[id]/route';
import { POST as unitTestStart } from '@/app/api/english/unit-tests/route';
import { POST as unitTestSave } from '@/app/api/english/unit-tests/[id]/route';
import { POST as sync } from '@/app/api/offline/sync/route';
import { childHandlers as textbook } from '@/lib/server/textbook/http';
import { kaardimangHandlers } from '@/lib/server/kaardimang/http';

// B4: each phone remembers its child. The family session lets any device in;
// the signed device binding decides which child a device may act for.


beforeEach(() => {
  vi.stubEnv('APP_SESSION_SECRET_CURRENT', 'device-binding-test-secret-0123456789abcdef');
  vi.stubEnv('APP_SESSION_SECRET_PREVIOUS', '');
  vi.stubEnv('APP_ORIGIN', 'https://example.test');
  setDeviceBindingRequired(false);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('device binding decision', () => {
  it('lets a bound phone act only for its own child', () => {
    expect(deviceMayActAs('kiur', 'kiur', false)).toEqual({ ok: true });
    expect(deviceMayActAs('kiur', 'kirsi', false)).toMatchObject({ ok: false, code: 'device_other_child' });
    expect(deviceMayActAs('kirsi', 'kiur', true)).toMatchObject({ ok: false, code: 'device_other_child' });
  });

  it('lets a parent device act for both children', () => {
    expect(deviceMayActAs('both', 'kiur', true)).toEqual({ ok: true });
    expect(deviceMayActAs('both', 'kirsi', true)).toEqual({ ok: true });
  });

  it('keeps unbound devices working until the parent requires binding', () => {
    expect(deviceMayActAs(null, 'kirsi', false)).toEqual({ ok: true });
    expect(deviceMayActAs(null, 'kirsi', true)).toMatchObject({ ok: false, code: 'device_not_bound' });
  });

  it('lets a removed device act for nobody, with or without "nõua sidumist"', () => {
    for (const required of [false, true]) {
      for (const learner of ['kiur', 'kirsi'] as const) {
        expect(deviceMayActAs('removed', learner, required)).toMatchObject({ ok: false, code: 'device_removed' });
      }
    }
  });

  it('names the bound child in Estonian', () => {
    const decision = deviceMayActAs('kirsi', 'kiur', false);
    expect(decision.ok ? '' : decision.message).toBe('See seade on seotud lapsega Kirsi. Teise lapse eest siin midagi muuta ei saa.');
  });

  it('redirects only the other child pages on a bound device', () => {
    expect(redirectForBoundDevice('/kirsi/pood', 'kiur')).toBe('/vale-seade?laps=kirsi');
    expect(redirectForBoundDevice('/kiur', 'kirsi')).toBe('/vale-seade?laps=kiur');
    expect(redirectForBoundDevice('/kiur/pood', 'kiur')).toBeNull();
    expect(redirectForBoundDevice('/kirsi', 'both')).toBeNull();
    expect(redirectForBoundDevice('/kirsi', null)).toBeNull();
    expect(redirectForBoundDevice('/kiurx', 'kirsi')).toBeNull();
    expect(redirectForBoundDevice('/vanem', 'kirsi')).toBeNull();
  });
});

describe('device binding cookie', () => {
  it('round-trips and refuses a tampered or foreign token', async () => {
    const token = await signDeviceBinding('kirsi');
    expect((await verifyDeviceBindingToken(token))?.binding).toBe('kirsi');
    const [payload, signature] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), binding: 'both' })).toString('base64url');
    expect(await verifyDeviceBindingToken(`${forged}.${signature}`)).toBeNull();
    vi.stubEnv('APP_SESSION_SECRET_CURRENT', 'another-secret-entirely-0123456789abcdefgh');
    expect(await verifyDeviceBindingToken(token)).toBeNull();
    expect(await verifyDeviceBindingToken('both')).toBeNull();
  });
});

async function cookieFor(binding: DeviceBinding | null) {
  return binding ? `${DEVICE_BINDING_COOKIE}=${await signDeviceBinding(binding)}` : '';
}

function post(path: string, body: unknown, cookie: string) {
  return new NextRequest(`https://example.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body)
  });
}

const device = {
  deviceId: '018f47f6-9f2c-7b9a-8a2e-123456789abc',
  appVersion: 'test',
  timeZone: 'Europe/Tallinn',
  clientNow: '2026-07-13T10:00:00.000Z'
};

const uuid = '018f47f6-9f2c-7b9a-8a2e-123456789abd';
type Handler = (req: NextRequest) => Promise<Response>;
const lessonParams = { params: Promise.resolve({ courseId: 'loodusopetus', unitId: 'unit-1', lessonId: 'lesson-1' }) };

// Every child write route, called as `learner`.
const routes: Array<{ name: string; call: (learner: 'kiur' | 'kirsi', cookie: string) => Promise<Response>; fixedLearner?: 'kiur' }> = [
  { name: 'store/purchase', call: (l, c) => purchase(post('/api/store/purchase', { learner: l, itemId: 987654 }, c)) },
  { name: 'store/freeze', call: (l, c) => freeze(post('/api/store/freeze', { learner: l }, c)) },
  { name: 'store/sticker', call: (l, c) => sticker(post('/api/store/sticker', { learner: l, pageId: 'mets' }, c)) },
  { name: 'store/sticker-gift', call: (l, c) => stickerGift(post('/api/store/sticker-gift', { learner: l, stickerId: 'pere-sipsu' }, c)) },
  { name: 'store/gift', call: (l, c) => gift(post('/api/store/gift', { from: l, to: l === 'kiur' ? 'kirsi' : 'kiur', amount: 1 }, c)) },
  { name: 'tasks/complete', call: (l, c) => complete(post('/api/tasks/complete', { learner: l, assignmentId: 987654 }, c)) },
  { name: 'remediation', call: (l, c) => remediationStart(post('/api/remediation', { learner: l }, c)) },
  { name: 'remediation/[id]', call: (l, c) => remediationSubmit(post('/api/remediation/1', { learner: l, answers: [] }, c), { params: Promise.resolve({ sessionId: '1' }) }) },
  { name: 'english/sessions', fixedLearner: 'kiur', call: (_l, c) => englishStart(post('/api/english/sessions', { mode: 'study', unitId: 'u1' }, c)) },
  { name: 'english/sessions/[id]', fixedLearner: 'kiur', call: (_l, c) => englishAction(post(`/api/english/sessions/vs_${uuid}`, { actionId: 'a' }, c), { params: Promise.resolve({ id: `vs_${uuid}` }) }) },
  { name: 'english/unit-tests', fixedLearner: 'kiur', call: (_l, c) => unitTestStart(post('/api/english/unit-tests', { unitId: 'u1' }, c)) },
  { name: 'english/unit-tests/[id]', fixedLearner: 'kiur', call: (_l, c) => unitTestSave(post('/api/english/unit-tests/x', { revision: 0, answers: {} }, c), { params: Promise.resolve({ id: `ut_${uuid}` }) }) },
  { name: 'textbook lesson complete', fixedLearner: 'kiur', call: (_l, c) => textbook.lessonComplete.POST(post('/api/textbook/x', { actionId: uuid }, c), lessonParams) },
  { name: 'kaardimang start', call: (l, c) => (kaardimangHandlers('child').start.POST as Handler)(post(`/api/kaardimang/rounds?player=${l}`, { actionId: uuid }, c)) }
];

async function code(response: Response) {
  return ((await response.clone().json().catch(() => ({}))) as { code?: string }).code;
}

async function message(response: Response) {
  return ((await response.clone().json().catch(() => ({}))) as { message?: string }).message ?? '';
}

describe.each(routes)('$name', ({ call, fixedLearner }) => {
  const learner = fixedLearner ?? 'kiur';
  const other = learner === 'kiur' ? 'kirsi' : 'kiur';

  it('refuses a device bound to the other child with 403', async () => {
    const response = await call(learner, await cookieFor(other));
    expect(response.status).toBe(403);
    expect(await message(response)).toContain(`lapsega ${other === 'kiur' ? 'Kiur' : 'Kirsi'}`);
  });

  it('lets the own child and a parent device past the binding check', async () => {
    for (const binding of [learner, 'both'] as const) {
      const response = await call(learner, await cookieFor(binding));
      expect(['device_other_child', 'device_not_bound']).not.toContain(await code(response));
      expect(await message(response)).not.toContain('seotud lapsega');
    }
  });

  // Audit 4.12 #22: removing Kiur's phone from the list used to make it
  // unbound, and an unbound device may act for both children.
  it('refuses a device the parent removed from the list, for either child', async () => {
    const id = registerDevice({ id: null, binding: other, device: 'iPhone', app: 'app' });
    const cookie = `${DEVICE_BINDING_COOKIE}=${await signDeviceBinding(other, Date.now(), id)}`;
    removeDevice(id);
    const response = await call(learner, cookie);
    expect(response.status).toBe(403);
    expect(await message(response)).toContain('Vanem eemaldas selle seadme');
  });

  it('keeps an unbound device working until binding is required', async () => {
    const before = await call(learner, '');
    expect(await code(before)).not.toBe('device_not_bound');
    expect(await message(before)).not.toContain('pole veel lapsega seotud');
    setDeviceBindingRequired(true);
    const after = await call(learner, '');
    expect(after.status).toBe(403);
    expect(await message(after)).toContain('pole veel lapsega seotud');
  });
});

// Offline sync refuses per record, not per batch: one record for the other
// child must not stop the rest of the phone's outbox from syncing.
describe('offline/sync push on a bound device', () => {
  const action = (learner: 'kiur' | 'kirsi', clientActionId: string) => ({ clientActionId, deviceId: device.deviceId, learner, actionType: 'complete', taskDate: '2026-07-13', templateId: null, completedAt: null });
  const own = '018f47f6-9f2c-7b9a-8a2e-1234567890a1';
  const foreign = '018f47f6-9f2c-7b9a-8a2e-1234567890a2';
  async function push(cookie: string) {
    const response = await sync(post('/api/offline/sync', {
      protocolVersion: 2, phase: 'push', pushKind: 'actions', device, cursor: {},
      pending: { taskActions: [action('kiur', own), action('kirsi', foreign)], remediationActions: [] }
    }, cookie));
    const body = await response.json() as { taskActionResults: Array<{ clientActionId: string; status: string; reasonCode?: string; message?: string }> };
    return { status: response.status, results: new Map(body.taskActionResults?.map((result) => [result.clientActionId, result])) };
  }

  it("refuses only the other child's records and settles the rest", async () => {
    const { status, results } = await push(await cookieFor('kiur'));
    expect(status).toBe(200);
    expect(results.get(foreign)).toMatchObject({ status: 'rejected', reasonCode: 'device_other_child' });
    expect(results.get(foreign)?.message).toContain('lapsega Kiur');
    expect(results.get(own)?.reasonCode).not.toBe('device_other_child');
  });

  it('lets a parent device push for both children', async () => {
    const { results } = await push(await cookieFor('both'));
    for (const id of [own, foreign]) expect(['device_other_child', 'device_not_bound']).not.toContain(results.get(id)?.reasonCode);
  });

  it("refuses a removed device's records for both children", async () => {
    const id = registerDevice({ id: null, binding: 'kiur', device: 'iPhone', app: 'app' });
    const cookie = `${DEVICE_BINDING_COOKIE}=${await signDeviceBinding('kiur', Date.now(), id)}`;
    expect((await push(cookie)).results.get(own)?.reasonCode).not.toBe('device_removed');
    removeDevice(id);
    const { status, results } = await push(cookie);
    expect(status).toBe(200);
    expect(results.get(own)).toMatchObject({ status: 'rejected', reasonCode: 'device_removed' });
    expect(results.get(foreign)).toMatchObject({ status: 'rejected', reasonCode: 'device_removed' });
  });

  it("refuses an unbound device's records only once binding is required", async () => {
    expect((await push('')).results.get(own)?.reasonCode).not.toBe('device_not_bound');
    setDeviceBindingRequired(true);
    const { status, results } = await push('');
    expect(status).toBe(200);
    expect(results.get(own)).toMatchObject({ status: 'rejected', reasonCode: 'device_not_bound' });
    expect(results.get(foreign)).toMatchObject({ status: 'rejected', reasonCode: 'device_not_bound' });
  });
});

describe('pages of the other child on a bound device', () => {
  async function navigate(path: string, binding: DeviceBinding | null, dest = 'document', extra: Record<string, string> = {}) {
    const family = await issueSession('family', { maxAgeSeconds: 60 });
    const cookie = [`${APP_ACCESS_COOKIE}=${family.token}`, await cookieFor(binding)].filter(Boolean).join('; ');
    return middleware(new NextRequest(`https://example.test${path}`, { headers: { cookie, 'sec-fetch-dest': dest, ...extra } }));
  }

  it('sends an in-app tap (a Next.js router fetch) to the stop page too', async () => {
    // Kaur 21.11: on Kiur's bound phone, tapping Kirsi's card on the home page
    // opened Kirsi's page, because only full page loads were redirected.
    // Next strips RSC: 1 before middleware; the router's Next-Url header stays.
    const response = await navigate('/kirsi', 'kiur', 'empty', { 'next-url': '/' });
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get('location')!).pathname + new URL(response.headers.get('location')!).search).toBe('/vale-seade?laps=kirsi');
  });

  it('sends a navigation to the stop page, not into the bound child', async () => {
    const response = await navigate('/kirsi/pood', 'kiur');
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get('location')!).pathname + new URL(response.headers.get('location')!).search).toBe('/vale-seade?laps=kirsi');
  });

  it('leaves own pages, parent devices and service-worker precache fetches alone', async () => {
    expect((await navigate('/kiur/pood', 'kiur')).headers.get('x-middleware-next')).toBe('1');
    expect((await navigate('/kirsi', 'both')).headers.get('x-middleware-next')).toBe('1');
    expect((await navigate('/kirsi', null)).headers.get('x-middleware-next')).toBe('1');
    expect((await navigate('/kirsi', 'kiur', 'empty')).headers.get('x-middleware-next')).toBe('1');
  });
});

describe('peek mode and offline sync (C3b)', () => {
  async function syncAs(phase: 'push' | 'pull', options: { parent: boolean; optOut?: boolean }) {
    const parent = options.parent ? await issueSession('parent', { maxAgeSeconds: 60, authVersion: 1 }) : null;
    const cookie = [parent ? `${PARENT_SESSION_COOKIE}=${parent.token}` : '', options.optOut ? 'harjutaja_peek_off=1' : ''].filter(Boolean).join('; ');
    const body = phase === 'push'
      ? { protocolVersion: 2, phase, pushKind: 'attempts', device, cursor: {}, pending: { attempts: [] } }
      : { protocolVersion: 2, phase, device, cursor: {} };
    return sync(post('/api/offline/sync', body, cookie));
  }

  it('refuses a push while a parent peeks', async () => {
    const response = await syncAs('push', { parent: true });
    expect(response.status).toBe(403);
    expect(await code(response)).toBe('peek_read_only');
  });

  it('keeps the pull working while peeking, and pushes for the child or "Vaata nagu laps"', async () => {
    expect((await syncAs('pull', { parent: true })).status).toBe(200);
    expect((await syncAs('push', { parent: false })).status).toBe(200);
    expect((await syncAs('push', { parent: true, optOut: true })).status).toBe(200);
  });
});
