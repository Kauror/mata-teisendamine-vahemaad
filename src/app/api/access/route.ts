import { NextRequest, NextResponse } from 'next/server';
import {
  APP_ACCESS_COOKIE,
  APP_CSRF_COOKIE,
  createAppAccessSession,
  FAMILY_SESSION_MAX_AGE_SECONDS,
  isValidAppAccessPin
} from '@/lib/appAccess';
import { loginIdentity, reserveLoginAttempt, waitForLoginSlowdown, type LoginReservation } from '@/lib/auth/rateLimit';
import { hasExactOrigin } from '@/lib/auth/session';
import { PublicRequestError, readJsonBody } from '@/lib/server/http/requestValidation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  if (!hasExactOrigin(req.headers.get('origin'))) {
    return NextResponse.json({ code: 'invalid_origin', message: 'Päringu päritolu ei sobi.' }, { status: 403 });
  }
  const identity = loginIdentity(req.headers);
  // Counted as a failure before anything awaits, so parallel guesses cannot
  // all slip past the check (audit 4.12 #30); a right PIN takes it back.
  let attempt: LoginReservation;
  try {
    attempt = reserveLoginAttempt('family_login', identity);
  } catch (error) {
    const retryAfter = Number((error as { retryAfterSeconds?: number }).retryAfterSeconds ?? 60);
    return NextResponse.json({ code: 'rate_limited', message: 'Liiga palju katseid.' }, { status: 429, headers: { 'Retry-After': String(retryAfter) } });
  }
  // A global flood of failures slows every attempt down a little; it never
  // locks the family out (C3).
  await waitForLoginSlowdown(attempt.slowdownMs);
  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    if (error instanceof PublicRequestError) {
      return NextResponse.json({ code: error.code, message: error.message }, { status: error.status });
    }
    throw error;
  }
  const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const pin = typeof record.pin === 'string' ? record.pin : '';

  if (!await isValidAppAccessPin(pin)) {
    return NextResponse.json({ message: 'Vale PIN.' }, { status: 401 });
  }

  attempt.succeeded();
  const session = await createAppAccessSession();
  const response = NextResponse.json({ ok: true });
  const cookieOptions = {
    sameSite: 'strict' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: FAMILY_SESSION_MAX_AGE_SECONDS
  };
  response.cookies.set(APP_ACCESS_COOKIE, session.token, {
    ...cookieOptions,
    httpOnly: true,
  });
  response.cookies.set(APP_CSRF_COOKIE, session.payload.csrf, { ...cookieOptions, httpOnly: false });
  return response;
}
