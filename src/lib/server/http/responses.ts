import { NextRequest, NextResponse } from 'next/server';
import { isLearner } from '@/lib/shared/types';
import { ParentAuthRequiredError, parentAuthRequiredResponse } from '@/lib/server/http/parentGuard';
import { DEFAULT_JSON_BODY_BYTES } from '@/lib/server/http/jsonRequest';
import { publicErrorMessage, readJsonBody } from '@/lib/server/http/requestValidation';
import { logServerError } from '@/lib/server/errorLog';
import type { Learner } from '@/lib/tasks';

// HTTP glue shared by the API routes (audit 4.12 P3). Known domain errors keep
// the status and body each route always gave them; anything unexpected is a
// 500, so a client that retries on a server error retries it instead of
// treating it as the final answer.

export const SERVER_ERROR_MESSAGE = 'Midagi läks valesti. Proovi uuesti.';

// The learner a request names, or null.
export function parseLearner(value: unknown): Learner | null {
  return isLearner(value) ? value : null;
}

// The {message} routes. Domain code throws a plain Error with a user-facing
// Estonian text: that is the route's own refusal and keeps its status (400 or
// 409). Every other error is unexpected: logged, answered with the route's
// fallback text and status 500.
export function publicErrorResponse(error: unknown, fallback: string, status: 400 | 409) {
  if (error instanceof Error && Object.getPrototypeOf(error) === Error.prototype) {
    return NextResponse.json({ message: error.message }, { status });
  }
  return NextResponse.json({ message: publicErrorMessage(error, fallback) }, { status: 500 });
}

// The {code, message} modules: the unexpected error after a module's own
// mapping found no known error.
export function serverErrorResponse(label: string, error: unknown) {
  console.error(`${label} request failed`, error);
  void logServerError(label, error);
  return NextResponse.json({ code: 'server_error', message: SERVER_ERROR_MESSAGE }, { status: 500 });
}

type ErrorClass = abstract new (...args: never[]) => Error;
export type DomainErrorRule = {
  types: readonly ErrorClass[];
  status: number;
  code: string;
  // Extra fields of the body, e.g. the fresh state a stale page needs.
  extra?: (error: Error) => Record<string, unknown>;
};

// One mapper from a module's error classes to {code, message, ...extra} with
// the rule's status; unknown errors become serverErrorResponse.
export function domainErrorResponse(error: unknown, label: string, rules: readonly DomainErrorRule[]) {
  if (error instanceof Error) {
    const rule = rules.find((item) => item.types.some((type) => error instanceof type));
    if (rule) return NextResponse.json({ code: rule.code, message: error.message, ...rule.extra?.(error) }, { status: rule.status });
  }
  return serverErrorResponse(label, error);
}

// Runs a route's work and answers with its JSON, or with toResponse(error).
export async function runJsonRoute(work: () => Promise<unknown> | unknown, toResponse: (error: unknown) => NextResponse) {
  try {
    return NextResponse.json(await work());
  } catch (error) {
    if (error instanceof ParentAuthRequiredError) return parentAuthRequiredResponse();
    return toResponse(error);
  }
}

// The request body of an action route (textbook, Kaardimäng): a bounded JSON
// object, else the module's own invalid_request error.
export async function readJsonObject(req: NextRequest, invalid: (message: string) => Error): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await readJsonBody(req, DEFAULT_JSON_BODY_BYTES);
  } catch {
    throw invalid('Päring on vigane.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('Päring on vigane.');
  return body as Record<string, unknown>;
}

// The retry key every action carries (lib/textbook/api.ts ACTION_ID_PATTERN).
export function actionIdFrom(body: Record<string, unknown>, pattern: RegExp, invalid: (message: string) => Error): string {
  const actionId = body.actionId;
  if (typeof actionId !== 'string' || !pattern.test(actionId)) throw invalid('Tegevuse tunnus puudub.');
  return actionId;
}

// The revision the page acted on; missingMessage names the module's thing.
export function revisionFrom(body: Record<string, unknown>, invalid: (message: string) => Error, missingMessage: string): number {
  const revision = body.revision;
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0) throw invalid(missingMessage);
  return revision;
}

// The 429 the login routes give while an identity is locked out.
export function rateLimitedResponse(error: unknown, message = 'Liiga palju katseid.') {
  const retryAfter = Number((error as { retryAfterSeconds?: number }).retryAfterSeconds ?? 60);
  return NextResponse.json({ code: 'rate_limited', message }, { status: 429, headers: { 'Retry-After': String(retryAfter) } });
}
