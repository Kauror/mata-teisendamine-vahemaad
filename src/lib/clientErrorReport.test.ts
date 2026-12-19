import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_ERROR_ENDPOINT, describeThrown, MAX_REPORTS_PER_PAGE_LOAD, reportClientError, resetClientErrorReportsForTests } from '@/lib/clientErrorReport';

// Audit 19.12 C3: the browser reporter sends each distinct error once, at
// most a few per page load, and never throws.

beforeEach(() => {
  resetClientErrorReportsForTests();
  vi.stubGlobal('window', { location: { pathname: '/kiur' } });
});
afterEach(() => vi.unstubAllGlobals());

describe('reportClientError', () => {
  it('posts the message, stack, digest and page path', () => {
    const send = vi.fn(async () => new Response('{}'));
    expect(reportClientError({ message: 'boom', stack: 'at x', digest: 'd1' }, send)).toBe(true);
    expect(send).toHaveBeenCalledWith(CLIENT_ERROR_ENDPOINT, expect.objectContaining({ method: 'POST', keepalive: true }));
    const init = (send.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(String(init.body))).toEqual({ message: 'boom', stack: 'at x', digest: 'd1', url: '/kiur' });
  });

  it('sends a repeated message once and stops after the per-page cap', () => {
    const send = vi.fn(async () => new Response('{}'));
    reportClientError({ message: 'same' }, send);
    reportClientError({ message: 'same' }, send);
    for (let index = 0; index < 10; index += 1) reportClientError({ message: `other ${index}` }, send);
    expect(send).toHaveBeenCalledTimes(MAX_REPORTS_PER_PAGE_LOAD);
  });

  it('never throws, whether sending fails or rejects', async () => {
    expect(reportClientError({ message: 'a' }, vi.fn(() => { throw new Error('no'); }) as unknown as typeof fetch)).toBe(false);
    expect(reportClientError({ message: 'b' }, vi.fn(async () => { throw new TypeError('offline'); }))).toBe(true);
    await Promise.resolve();
    expect(reportClientError({ message: '' }, vi.fn())).toBe(false);
  });
});

describe('describeThrown', () => {
  it('reads errors, strings and other values', () => {
    expect(describeThrown(new TypeError('bad'))).toMatchObject({ message: 'bad' });
    expect(describeThrown('text')).toEqual({ message: 'text' });
    expect(describeThrown({ code: 1 })).toEqual({ message: '{"code":1}' });
  });
});
