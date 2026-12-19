import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';
import { issueSession } from '@/lib/auth/session';
import { APP_ACCESS_COOKIE, PARENT_SESSION_COOKIE } from '@/lib/auth/constants';

beforeAll(() => {
  process.env.APP_SESSION_SECRET_CURRENT = 'middleware-test-secret-0123456789abcdef';
  process.env.APP_ORIGIN = 'https://example.test';
});

async function request(options: { parent?: boolean; csrf?: string } = {}) {
  const family = await issueSession('family', { maxAgeSeconds: 60 });
  const parent = options.parent ? await issueSession('parent', { maxAgeSeconds: 60, authVersion: 1 }) : null;
  const cookie = [
    `${APP_ACCESS_COOKIE}=${family.token}`,
    parent ? `${PARENT_SESSION_COOKIE}=${parent.token}` : null
  ].filter(Boolean).join('; ');
  return {
    parent,
    response: await middleware(new NextRequest('https://example.test/api/parent/history/1', {
      method: 'DELETE',
      headers: {
        cookie,
        origin: 'https://example.test',
        'x-csrf-token': options.csrf ?? ''
      }
    }))
  };
}

describe('parent mutation middleware', () => {
  it('keeps normal family-session history reads available', async () => {
    const family = await issueSession('family', { maxAgeSeconds: 60 });
    const response = await middleware(new NextRequest('https://example.test/api/history', {
      headers: { cookie: `${APP_ACCESS_COOKIE}=${family.token}` }
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });

  it('rejects a family session without a parent session', async () => {
    expect((await request()).response.status).toBe(401);
  });

  it('rejects a parent session without its exact CSRF token', async () => {
    expect((await request({ parent: true, csrf: 'wrong' })).response.status).toBe(403);
  });

  it('allows a parent session carrying its exact CSRF token', async () => {
    const family = await issueSession('family', { maxAgeSeconds: 60 });
    const parent = await issueSession('parent', { maxAgeSeconds: 60, authVersion: 1 });
    const response = await middleware(new NextRequest('https://example.test/api/parent/history/1', {
      method: 'DELETE',
      headers: {
        cookie: `${APP_ACCESS_COOKIE}=${family.token}; ${PARENT_SESSION_COOKIE}=${parent.token}`,
        origin: 'https://example.test',
        'x-csrf-token': parent.payload.csrf
      }
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });
});

describe('build id on pages (OFF-03)', () => {
  async function get(path: string) {
    const family = await issueSession('family', { maxAgeSeconds: 60 });
    return middleware(new NextRequest(`https://example.test${path}`, { headers: { cookie: `${APP_ACCESS_COOKIE}=${family.token}` } }));
  }

  afterEach(() => vi.unstubAllEnvs());

  it('stamps authenticated page responses with the build id the worker compares against', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_BUILD_ID', 'build-b');
    expect((await get('/kiur')).headers.get('x-app-build-id')).toBe('build-b');
  });

  it('leaves API responses and builds without an id unstamped', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_BUILD_ID', 'build-b');
    expect((await get('/api/history')).headers.get('x-app-build-id')).toBeNull();
    vi.stubEnv('NEXT_PUBLIC_APP_BUILD_ID', '');
    expect((await get('/kiur')).headers.get('x-app-build-id')).toBeNull();
  });
});

describe('public static files (SEC-02)', () => {
  it('keeps real static files public without a family session', async () => {
    for (const path of ['/favicon.ico', '/icon.png', '/web-app-manifest-192x192.png', '/textbook-images/maa-kuju.webp', '/kaardimang/maps/nasa-apollo17-blue-marble.webp']) {
      const response = await middleware(new NextRequest(`https://example.test${path}`));
      expect(response.headers.get('x-middleware-next'), path).toBe('1');
    }
  });

  it('never lets a file extension skip the family session on API routes or dynamic pages', async () => {
    for (const path of ['/api/history/1.png', '/api/parent/textbook/preview/courses/x.svg', '/api/remediation/1.txt', '/history/1.png', '/kiur/loodusopetus/opik/u1.jpg']) {
      const response = await middleware(new NextRequest(`https://example.test${path}`));
      expect(response.headers.get('x-middleware-next'), path).toBeNull();
      expect([401, 307], path).toContain(response.status);
    }
  });
});

// Audit 19.12 C3: the browser error reporter needs the family session and the
// page's own Origin, and a peeking parent's phone may still report (it writes
// only an error row, never the child's data).
describe('browser error reports', () => {
  const report = (headers: Record<string, string>) => middleware(new NextRequest('https://example.test/api/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ message: 'boom' })
  }));

  it('needs the family session and the exact Origin', async () => {
    const family = await issueSession('family', { maxAgeSeconds: 60 });
    expect((await report({ origin: 'https://example.test' })).status).toBe(401);
    expect((await report({ origin: 'https://evil.test', cookie: `${APP_ACCESS_COOKIE}=${family.token}` })).status).toBe(403);
    expect((await report({ cookie: `${APP_ACCESS_COOKIE}=${family.token}` })).status).toBe(403);
  });

  it('passes with a family session, also while a parent is peeking', async () => {
    const family = await issueSession('family', { maxAgeSeconds: 60 });
    const parent = await issueSession('parent', { maxAgeSeconds: 60, authVersion: 1 });
    for (const cookie of [`${APP_ACCESS_COOKIE}=${family.token}`, `${APP_ACCESS_COOKIE}=${family.token}; ${PARENT_SESSION_COOKIE}=${parent.token}`]) {
      const response = await report({ origin: 'https://example.test', cookie });
      expect(response.headers.get('x-middleware-next')).toBe('1');
    }
  });
});
