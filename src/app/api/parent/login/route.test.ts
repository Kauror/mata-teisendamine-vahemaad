import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import db from '@/lib/db';
import { hashSecret } from '@/lib/auth/password';
import { POST } from '@/app/api/parent/login/route';

// Audit 4.12 #30: the parent sign-in counts each guess before its hash is
// checked, so a parallel burst cannot get past the five free failures.

let passwordHash = '';
beforeAll(() => { passwordHash = hashSecret('right-password'); });
beforeEach(() => {
  process.env.PARENT_PASSWORD_HASH = passwordHash;
  db.exec('DELETE FROM parent_settings;');
  db.exec('DELETE FROM auth_login_limits;');
});

const login = (password: string) => POST(new NextRequest('https://example.test/api/parent/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ password })
}));

describe('POST /api/parent/login', { timeout: 60_000 }, () => {
  it('refuses a parallel burst of guesses past the five free failures', async () => {
    const responses = await Promise.all(Array.from({ length: 12 }, () => login('guess')));
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(7);
  });
});
