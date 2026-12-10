import { NextResponse } from 'next/server';
import { hasParentSession } from '@/lib/parentAuth';

// The one answer every parent-only API gives without a parent session: the
// same 401 body the middleware sends a parent write without a cookie. The
// plain /api/parent routes wrap their handlers in withParent; the textbook,
// Kaardimäng and Korrutusmäng modules call requireParentSession inside their
// own error handling, and runJsonRoute turns its error into this response.

export const PARENT_AUTH_REQUIRED_CODE = 'parent_auth_required';
export const PARENT_AUTH_REQUIRED_MESSAGE = 'Vanema sisselogimine on vajalik.';

export function parentAuthRequiredResponse() {
  return NextResponse.json({ code: PARENT_AUTH_REQUIRED_CODE, message: PARENT_AUTH_REQUIRED_MESSAGE }, { status: 401 });
}

export class ParentAuthRequiredError extends Error {
  constructor() {
    super(PARENT_AUTH_REQUIRED_MESSAGE);
  }
}

export async function requireParentSession() {
  if (!await hasParentSession()) throw new ParentAuthRequiredError();
}

// A route handler that runs only for a signed-in parent.
export function withParent<Args extends unknown[], Result extends Response>(handler: (...args: Args) => Result | Promise<Result>) {
  return async (...args: Args): Promise<Result | NextResponse> => {
    if (!await hasParentSession()) return parentAuthRequiredResponse();
    return handler(...args);
  };
}
