import { NextRequest, NextResponse } from 'next/server';
import { isParentPasswordConfigured, setParentSession, verifyParentPassword } from '@/lib/parentAuth';
import { loginIdentity, reserveLoginAttempt, waitForLoginSlowdown, type LoginReservation } from '@/lib/auth/rateLimit';
import { PublicRequestError, readJsonBody } from '@/lib/server/http/requestValidation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  if (!isParentPasswordConfigured()) {
    return NextResponse.json({ message: 'Lapsevanema parooli räsi puudub.' }, { status: 503 });
  }

  const identity = loginIdentity(req.headers);
  // Counted as a failure before anything awaits, so parallel guesses cannot
  // all slip past the check (audit 4.12 #30); the right password takes it back.
  let attempt: LoginReservation;
  try {
    attempt = reserveLoginAttempt('parent_login', identity);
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
  const password = typeof body === 'object' && body !== null ? String((body as Record<string, unknown>).password ?? '') : '';
  if (!await verifyParentPassword(password)) {
    return NextResponse.json({ message: 'Vale parool.' }, { status: 401 });
  }

  attempt.succeeded();
  await setParentSession();
  return NextResponse.json({ ok: true });
}
