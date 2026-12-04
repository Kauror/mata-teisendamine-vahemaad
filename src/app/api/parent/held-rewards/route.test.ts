import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import db from '@/lib/db';
import { updateChildLearningExerciseStatus } from '@/lib/learningExercises';
import { insertAttempt } from '@/lib/offline/server/insertAttempt';
import { cid, FIXTURE_EXERCISE, resetAttemptData, serveGrant, v2Attempt } from '@/lib/offline/server/v2AttemptFixture';
import { getBalance } from '@/lib/tasks';
import { GET, POST } from '@/app/api/parent/held-rewards/route';

// Audit 4.12 #12: a held exercise can be declined as well as approved, and
// either way it leaves the parent's "Vajab sinu otsust" list.

const session = vi.hoisted(() => ({ parent: true }));
vi.mock('@/lib/parentAuth', () => ({ hasParentSession: async () => session.parent }));

const post = (body: unknown) => POST(new NextRequest('https://example.test/api/parent/held-rewards', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
}));

const heldIds = async () => ((await (await GET()).json()) as { held: Array<{ id: number }> }).held.map((item) => item.id);

function heldAttempt(key: string) {
  // Done two days before it arrived: held as late_completion.
  insertAttempt(v2Attempt(serveGrant(), key, '2026-07-12T09:00:00.000Z', 15));
  return (db.prepare('SELECT id FROM attempts WHERE clientAttemptId = ?').get(cid(key)) as { id: number }).id;
}

beforeAll(() => {
  process.env.OFFLINE_PROTOCOL_V2_ENABLED = '1';
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  resetAttemptData();
  updateChildLearningExerciseStatus(FIXTURE_EXERCISE, 'kiur', 'permanent');
  session.parent = true;
});

describe('/api/parent/held-rewards', { timeout: 60_000 }, () => {
  it('declines a held exercise: no stars and off the list', async () => {
    const id = heldAttempt('route-decline-1');
    expect(await heldIds()).toContain(id);

    const res = await post({ attemptId: id, action: 'decline' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, declined: true });
    expect(await heldIds()).not.toContain(id);
    expect(getBalance('kiur')).toBe(0);

    // Declining again, or approving after a decline from another tab, is refused.
    expect((await post({ attemptId: id, action: 'decline' })).status).toBe(409);
    expect((await post({ attemptId: id, action: 'approve' })).status).toBe(409);
    expect(getBalance('kiur')).toBe(0);
  });

  it('still approves a held exercise', async () => {
    const id = heldAttempt('route-approve-1');
    expect((await post({ attemptId: id, action: 'approve' })).status).toBe(200);
    expect(await heldIds()).not.toContain(id);
    expect(getBalance('kiur')).toBe(1);
  });

  it('refuses an unknown action and a missing parent session', async () => {
    const id = heldAttempt('route-bad-1');
    expect((await post({ attemptId: id, action: 'delete' })).status).toBe(400);
    session.parent = false;
    expect((await post({ attemptId: id, action: 'decline' })).status).toBe(401);
    expect((await GET()).status).toBe(401);
  });
});
