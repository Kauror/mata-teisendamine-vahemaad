import { beforeEach, describe, expect, it, vi } from 'vitest';
import db from '@/lib/db';
import { registerDevice } from '@/lib/server/deviceRegistry';
import { addSubscription, deviceIdsWithNotifications, parseSubscription, removeDeviceSubscriptions, subscriptionsFor } from '@/lib/server/push/store';
import { learnerActiveOn } from '@/lib/server/push/activity';
import { PRACTICE_REMINDER_COUNT, parseReminderTime, practiceReminder, reminderDue } from '@/lib/practiceReminder';
import { noticeForChoreApproval } from '@/lib/server/push/parentNotices';

const sendPush = vi.hoisted(() => vi.fn(async () => ({ sent: 1, failed: 0, removed: 0 })));
vi.mock('@/lib/server/push/send', async (original) => ({ ...(await original<typeof import('@/lib/server/push/send')>()), sendPush }));

const { runPracticeReminders, tallinnMinutes } = await import('@/lib/server/push/practiceReminderLoop');

const sub = (n: number) => ({ endpoint: `https://push.example.test/${n}`, keys: { p256dh: `key${n}`, auth: `auth${n}` } });

function clear() {
  db.prepare("DELETE FROM parent_settings WHERE key IN ('device_registry', 'push_subscriptions', 'practice_reminder_last')").run();
}

beforeEach(() => {
  clear();
  sendPush.mockClear();
});

describe('practice reminder messages', () => {
  it('has ten messages, names the child and cycles a different one each day', () => {
    expect(PRACTICE_REMINDER_COUNT).toBe(10);
    const days = Array.from({ length: 10 }, (_, i) => `2026-12-${String(10 + i).padStart(2, '0')}`);
    const kiur = days.map((d) => practiceReminder('kiur', d));
    expect(new Set(kiur.map((m) => m.index)).size).toBe(10);
    expect(kiur.every((m) => `${m.title} ${m.body}`.includes('Kiur'))).toBe(true);
    expect(practiceReminder('kirsi', '2026-12-17').body + practiceReminder('kirsi', '2026-12-17').title).toContain('Kirsi');
    // The two children never get the same message on the same day.
    for (const d of days) expect(practiceReminder('kiur', d).index).not.toBe(practiceReminder('kirsi', d).index);
    expect(practiceReminder('kirsi', '2026-12-17').url).toBe('/kirsi');
  });

  it('speaks in a holiday voice during a school break, the two children apart', () => {
    const days = Array.from({ length: 5 }, (_, i) => `2026-12-${String(21 + i).padStart(2, '0')}`);
    for (const d of days) {
      const kiur = practiceReminder('kiur', d);
      const kirsi = practiceReminder('kirsi', d);
      expect(kiur.holiday).toBe(true);
      expect(`${kiur.title} ${kiur.body}`).toContain('Kiur');
      expect(`${kirsi.title} ${kirsi.body}`).toContain('Kirsi');
      expect(kiur.index).not.toBe(kirsi.index);
    }
    expect(new Set(days.map((d) => practiceReminder('kiur', d).index)).size).toBe(5);
    expect(practiceReminder('kiur', '2027-01-04').holiday).toBe(false);
  });

  it('reads the reminder time and its window', () => {
    expect(parseReminderTime(undefined)).toBe(17 * 60);
    expect(parseReminderTime('16:30')).toBe(16 * 60 + 30);
    expect(parseReminderTime('off')).toBeNull();
    expect(parseReminderTime('nonsense')).toBe(17 * 60);
    expect(reminderDue(17 * 60 - 1, 17 * 60)).toBe(false);
    expect(reminderDue(17 * 60, 17 * 60)).toBe(true);
    expect(reminderDue(20 * 60, 17 * 60)).toBe(false);
  });

  it('reads Tallinn wall-clock time across winter and summer', () => {
    expect(tallinnMinutes(new Date('2026-12-17T15:00:00Z'))).toBe(17 * 60);
    expect(tallinnMinutes(new Date('2026-06-17T14:00:00Z'))).toBe(17 * 60);
  });
});

describe('who a notification reaches', () => {
  it('sends a child reminder only to that child’s own phones and parent notices only to parent devices', () => {
    const kiur = registerDevice({ id: null, binding: 'kiur', device: 'iPhone', app: 'app' });
    const kirsi = registerDevice({ id: null, binding: 'kirsi', device: 'Android telefon', app: 'app' });
    const parent = registerDevice({ id: null, binding: 'both', device: 'iPhone', app: 'app' });
    addSubscription({ ...sub(1), deviceId: kiur });
    addSubscription({ ...sub(2), deviceId: kirsi });
    addSubscription({ ...sub(3), deviceId: parent });
    expect(subscriptionsFor('kiur').map((s) => s.deviceId)).toEqual([kiur]);
    expect(subscriptionsFor('kirsi').map((s) => s.deviceId)).toEqual([kirsi]);
    expect(subscriptionsFor('parent').map((s) => s.deviceId)).toEqual([parent]);
    expect(deviceIdsWithNotifications().sort()).toEqual([kiur, kirsi, parent].sort());

    // Re-binding Kiur's phone to Kirsi moves the reminder with it.
    registerDevice({ id: kiur, binding: 'kirsi', device: 'iPhone', app: 'app' });
    expect(subscriptionsFor('kiur')).toEqual([]);
    expect(subscriptionsFor('kirsi')).toHaveLength(2);

    removeDeviceSubscriptions(kirsi);
    expect(subscriptionsFor('kirsi').map((s) => s.deviceId)).toEqual([kiur]);
  });

  it('accepts only https push endpoints with keys', () => {
    const google = { ...sub(1), endpoint: 'https://fcm.googleapis.com/fcm/send/abc' };
    expect(parseSubscription(google)).toEqual(google);
    expect(parseSubscription({ ...sub(1), endpoint: 'http://fcm.googleapis.com/fcm/send/abc' })).toBeNull();
    expect(parseSubscription({ endpoint: 'https://x.test/1', keys: {} })).toBeNull();
    expect(parseSubscription(null)).toBeNull();
  });

  it('accepts only the browsers\' own push services as endpoints', () => {
    const at = (endpoint: string) => parseSubscription({ ...sub(1), endpoint })?.endpoint ?? null;
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/QGx',
      'https://wns2-par02p.notify.windows.com/w/?token=abc'
    ]) expect(at(ok)).toBe(ok);
    for (const bad of [
      'https://push.example.test/1',
      'https://fcm.googleapis.com.evil.test/x',
      'https://evilfcm.googleapis.com.test/x',
      'https://notfcm.googleapis.co/x',
      'https://192.168.1.10/x',
      'https://localhost/x',
      'https://fcm.googleapis.com:8443/x',
      'https://user:pw@fcm.googleapis.com/x'
    ]) expect(at(bad), bad).toBeNull();
  });

  it('words the parent notice with the child and the chore', () => {
    expect(noticeForChoreApproval('kirsi', 'Tolmuimeja')).toMatchObject({ body: 'Kirsi märkis tehtuks: Tolmuimeja', url: '/vanem' });
  });
});

describe('the 17:00 run', () => {
  const at17 = new Date('2026-12-17T15:05:00Z');

  it('does nothing before the reminder time', async () => {
    expect(await runPracticeReminders(new Date('2026-12-17T14:00:00Z'), 17 * 60)).toEqual([]);
    expect(sendPush).not.toHaveBeenCalled();
  });

  it('reminds a child with no activity today, skips one who practised, and runs once a day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at17);
    try {
      const today = '2026-12-17';
      expect(learnerActiveOn('kirsi', today)).toBe(false);
      db.prepare(`
        INSERT INTO korrutusmang_rounds (clientRoundId, learner, levelId, seed, generatorVersion, startedAt, completedAt, playDate, total, firstTryCorrect, wrong, finished, crowns, answersJson)
        VALUES ('r1', 'kirsi', 'w1-l1', 1, 'v1', ?, ?, ?, 10, 10, 0, 1, 3, '[]')
      `).run(at17.toISOString(), at17.toISOString(), today);
      expect(learnerActiveOn('kirsi', today)).toBe(true);
      expect(learnerActiveOn('kiur', today)).toBe(false);

      const outcomes = await runPracticeReminders(at17, 17 * 60);
      expect(outcomes).toEqual([
        { learner: 'kiur', action: 'sent', sent: 1 },
        { learner: 'kirsi', action: 'active' }
      ]);
      expect(sendPush).toHaveBeenCalledTimes(1);
      expect(sendPush).toHaveBeenCalledWith('kiur', expect.objectContaining({ url: '/kiur' }));

      sendPush.mockClear();
      const again = await runPracticeReminders(new Date(at17.getTime() + 10 * 60_000), 17 * 60);
      expect(again.every((o) => o.action === 'already')).toBe(true);
      expect(sendPush).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
