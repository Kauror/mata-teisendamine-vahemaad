import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKorrutusmangClient, flushPendingRounds, isPermanentRejection, keepPendingRound, readPendingRounds, type KmPendingRound } from './korrutusmangClient';
import { PEEK_READ_ONLY_CODE } from '@/lib/peekMode';

// Audit 19.12 R2/R3: a round waiting on the phone is dropped only when the
// server refuses it for good (400, 409, 422, or peek mode). A server error,
// an expired session, a 403 that a new session can lift or a rate limit keeps
// it, and the next successful flush sends it exactly once.

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); }
  };
}

const overview = { marker: 'fresh-overview' };

function round(id: string): KmPendingRound {
  return { kind: 'finish', body: { clientRoundId: id, levelId: 'w1-l1', seed: 1, startedAt: '2026-12-19T08:00:00.000Z', answers: [] } };
}

type Answer = { status: number; body?: unknown } | 'offline';

function stubFetch(answers: Answer[]) {
  const sent: string[] = [];
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    sent.push((JSON.parse(String(init?.body)) as { clientRoundId: string }).clientRoundId);
    const answer = answers.shift() ?? { status: 200, body: { overview } };
    if (answer === 'offline') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(answer.body ?? { message: 'Viga.' }), { status: answer.status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return sent;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  vi.stubGlobal('window', { localStorage: memoryStorage() });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function flush() {
  const client = createKorrutusmangClient('kiur');
  const result = flushPendingRounds('kiur', client);
  await vi.runAllTimersAsync();
  return result;
}

const ids = () => readPendingRounds('kiur').map((item) => item.body.clientRoundId);

describe('flushPendingRounds', () => {
  it.each([
    ['offline', 'offline' as Answer],
    ['500', { status: 500, body: { code: 'server_error', message: 'Midagi läks valesti. Proovi uuesti.' } } as Answer],
    ['503', { status: 503 } as Answer],
    ['401', { status: 401, body: { code: 'reauth_required', message: 'PIN on vajalik.' } } as Answer],
    ['403', { status: 403, body: { code: 'forbidden', message: 'See seade on teise lapse oma.' } } as Answer],
    ['429', { status: 429, body: { code: 'rate_limited', message: 'Liiga palju katseid.' } } as Answer]
  ])('keeps the round and the ones behind it after %s, and a later flush sends each once', async (_label, failure) => {
    keepPendingRound('kiur', round('round-a'));
    keepPendingRound('kiur', round('round-b'));
    // 'offline' throws on every retry of the same send (1 + 2 retries).
    const first = stubFetch(failure === 'offline' ? ['offline', 'offline', 'offline'] : [failure]);
    expect(await flush()).toBeNull();
    expect(new Set(first)).toEqual(new Set(['round-a']));
    expect(ids()).toEqual(['round-a', 'round-b']);

    const second = stubFetch([]);
    expect(await flush()).toEqual(overview);
    expect(second).toEqual(['round-a', 'round-b']);
    expect(ids()).toEqual([]);

    const third = stubFetch([]);
    expect(await flush()).toBeNull();
    expect(third).toEqual([]);
  });

  it.each([400, 409, 422])('drops a round the server refuses for good (%i) and goes on with the next', async (status) => {
    keepPendingRound('kiur', round('round-a'));
    keepPendingRound('kiur', round('round-b'));
    const sent = stubFetch([{ status, body: { code: 'invalid_request', message: 'Sellist taset ei ole.' } }]);
    expect(await flush()).toEqual(overview);
    expect(sent).toEqual(['round-a', 'round-b']);
    expect(ids()).toEqual([]);
  });

  it('drops a round played while a parent was peeking', async () => {
    keepPendingRound('kiur', round('round-a'));
    const sent = stubFetch([{ status: 403, body: { code: PEEK_READ_ONLY_CODE, message: 'Vaatad lapse vaadet.' } }]);
    expect(await flush()).toBeNull();
    expect(sent).toEqual(['round-a']);
    expect(ids()).toEqual([]);
  });
});

describe('isPermanentRejection', () => {
  it('is true only for 400, 409, 422 and the peek refusal', () => {
    for (const status of [400, 409, 422]) expect(isPermanentRejection({ ok: false, status })).toBe(true);
    for (const status of [0, 401, 403, 404, 408, 413, 429, 500, 502, 503, 504]) expect(isPermanentRejection({ ok: false, status })).toBe(false);
    expect(isPermanentRejection({ ok: false, status: 403, code: PEEK_READ_ONLY_CODE })).toBe(true);
  });
});
