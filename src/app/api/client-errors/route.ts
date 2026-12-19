import { NextRequest, NextResponse } from 'next/server';
import { recordClientError } from '@/lib/server/clientErrors';
import { readJsonBody } from '@/lib/server/http/requestValidation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// A browser error from one of the family's phones (audit 19.12 C3). The
// middleware already checks the Origin and the family session. The body is
// small and each field is cut to size; the store caps a burst.
const MAX_BODY_BYTES = 16 * 1024;

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await readJsonBody(req, MAX_BODY_BYTES);
  } catch {
    return NextResponse.json({ code: 'invalid_request', message: 'Päring on vigane.' }, { status: 400 });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ code: 'invalid_request', message: 'Päring on vigane.' }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  try {
    const stored = recordClientError({ ...record, userAgent: req.headers.get('user-agent') });
    return NextResponse.json({ stored });
  } catch {
    // Never worth a 500 loop from the reporter: the error is simply not kept.
    return NextResponse.json({ stored: false });
  }
}
