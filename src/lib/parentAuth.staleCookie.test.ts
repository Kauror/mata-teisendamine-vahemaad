import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import db from '@/lib/db';
import { hashSecret } from '@/lib/auth/password';
import { issueSession } from '@/lib/auth/session';
import { PARENT_CSRF_COOKIE, PARENT_SESSION_COOKIE } from '@/lib/auth/constants';
import { parentAuthVersion, replaceParentPasswordHash } from '@/lib/auth/parentState';

// B4: the middleware only checks the parent cookie's signature, so a cookie
// from before a password change keeps peek mode on. hasParentSession, which
// does see the database, must delete such a cookie.

type Written = { name: string; value: string; maxAge?: number };
const jar = {
  values: new Map<string, string>(),
  written: [] as Written[],
  readOnly: false,
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  },
  set(name: string, value: string, options: { maxAge?: number }) {
    if (this.readOnly) throw new Error('Cookies can only be modified in a Server Action or Route Handler.');
    this.written.push({ name, value, maxAge: options.maxAge });
  }
};
vi.mock('next/headers', () => ({ cookies: async () => jar }));

const { hasParentSession } = await import('@/lib/parentAuth');

async function signIn() {
  const session = await issueSession('parent', { maxAgeSeconds: 600, authVersion: parentAuthVersion(db) });
  jar.values.set(PARENT_SESSION_COOKIE, session.token);
  jar.values.set(PARENT_CSRF_COOKIE, session.payload.csrf);
}

beforeEach(() => {
  vi.stubEnv('APP_SESSION_SECRET_CURRENT', 'stale-cookie-test-secret-0123456789abcdef');
  vi.stubEnv('APP_SESSION_SECRET_PREVIOUS', '');
  replaceParentPasswordHash(db, hashSecret('first-password'));
  jar.values.clear();
  jar.written = [];
  jar.readOnly = false;
});
afterEach(() => vi.unstubAllEnvs());

describe('hasParentSession with a stale parent cookie (B4)', () => {
  it('keeps a current session and writes no cookie', async () => {
    await signIn();
    expect(await hasParentSession()).toBe(true);
    expect(jar.written).toEqual([]);
  });

  it('expires the session and CSRF cookies once the password has changed', async () => {
    await signIn();
    replaceParentPasswordHash(db, hashSecret('second-password'));
    expect(await hasParentSession()).toBe(false);
    expect(jar.written).toEqual([
      { name: PARENT_SESSION_COOKIE, value: '', maxAge: 0 },
      { name: PARENT_CSRF_COOKIE, value: '', maxAge: 0 }
    ]);
  });

  it('writes nothing when there is no parent cookie at all', async () => {
    expect(await hasParentSession()).toBe(false);
    expect(jar.written).toEqual([]);
  });

  it('still answers false where cookies cannot be written (a server component)', async () => {
    await signIn();
    replaceParentPasswordHash(db, hashSecret('second-password'));
    jar.readOnly = true;
    expect(await hasParentSession()).toBe(false);
  });
});
