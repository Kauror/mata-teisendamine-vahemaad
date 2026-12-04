import { afterEach, describe, expect, it, vi } from 'vitest';
import { newActionId, readResponseJson, sendWithRetry } from '@/lib/clientRequest';
import { ACTION_ID_PATTERN } from '@/lib/textbook/api';
import { createLearnerClient } from '@/app/components/textbook/textbookClient';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('client request helpers', () => {
  it('makes a retry key the server accepts, with or without crypto.randomUUID', () => {
    expect(newActionId()).toMatch(ACTION_ID_PATTERN);
    vi.stubGlobal('crypto', {});
    const fallback = newActionId();
    expect(fallback).toMatch(ACTION_ID_PATTERN);
    vi.stubGlobal('crypto', { randomUUID: () => 'x' });
    expect(newActionId()).toMatch(ACTION_ID_PATTERN);
  });

  it('reads a JSON body, or the fallback when there is none', async () => {
    expect(await readResponseJson(new Response('{"a":1}'), null)).toEqual({ a: 1 });
    expect(await readResponseJson(new Response('not json'), {})).toEqual({});
    expect(await readResponseJson(new Response(null, { status: 204 }), null)).toBeNull();
  });

  it('repeats a request lost in transit with the same init, then reports offline', async () => {
    vi.useFakeTimers();
    const inits: RequestInit[] = [];
    const request = vi.fn(async (_url: string, init?: RequestInit) => {
      inits.push(init!);
      throw new TypeError('Failed to fetch');
    });
    const init = { method: 'POST', body: '{"actionId":"abcdefgh"}' };
    const pending = sendWithRetry(request, '/x', init, 2);
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ kind: 'offline' });
    expect(request).toHaveBeenCalledTimes(3);
    expect(inits.every((item) => item === init)).toBe(true);
  });

  it('returns the first response, whatever its status, with its body', async () => {
    let calls = 0;
    const request = async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('Failed to fetch');
      return new Response('{"code":"stale"}', { status: 409 });
    };
    vi.useFakeTimers();
    const pending = sendWithRetry(request, '/x', {}, 2);
    await vi.runAllTimersAsync();
    const outcome = await pending;
    expect(outcome.kind).toBe('response');
    if (outcome.kind === 'response') {
      expect(outcome.response.status).toBe(409);
      expect(outcome.body).toEqual({ code: 'stale' });
    }
    expect(calls).toBe(2);
  });

  it('keeps the textbook client\'s results: data, mapped error, offline', async () => {
    const client = (response: () => Promise<Response>) => createLearnerClient('child', response);
    expect(await client(async () => new Response('{"ok":1}')).courseOverview('c')).toEqual({ ok: true, data: { ok: 1 } });
    const failed = await client(async () => new Response('{"code":"stale","message":"Vana."}', { status: 409 })).courseOverview('c');
    expect(failed).toEqual({ ok: false, error: { code: 'stale', status: 409, message: 'Vana.', retryable: true } });
    const offline = await client(async () => { throw new TypeError('offline'); }).courseOverview('c');
    expect(offline).toMatchObject({ ok: false, error: { code: 'offline', status: 0, retryable: true } });
  });
});
