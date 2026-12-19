// The browser side of the Korrutusmäng API. Online only, like Kaardimäng: a
// finish that cannot be sent is an honest 'offline' error. A finish lost in
// transit is retried with the SAME body (same clientRoundId), so the server
// counts it once.

import { csrfHeaders } from '@/lib/auth/client';
import { newActionId, RETRY_DELAYS_MS, sendWithRetry } from '@/lib/clientRequest';
import { PEEK_READ_ONLY_CODE } from '@/lib/peekMode';
import type { KmDuelRequest, KmDuelResponse, KmFinishRequest, KmFinishResponse, KmLearner, KmOverview, KmParentOverview } from '@/lib/korrutusmang/types';

// status 0: no answer at all (offline). code: the server's refusal code, if any.
export type KmResult<T> = { ok: true; data: T } | { ok: false; message: string; status: number; code?: string };

export const KM_OFFLINE_MESSAGE = 'Korrutusmäng vajab internetiühendust. Kontrolli ühendust ja proovi uuesti.';

export { newActionId };

async function send<T>(url: string, init: RequestInit, retries: number, csrf: 'app_csrf' | 'parent_csrf' = 'app_csrf'): Promise<KmResult<T>> {
  const headers = csrfHeaders(init.headers, csrf);
  const outcome = await sendWithRetry((input, options) => fetch(input, options), url, { ...init, headers }, retries);
  if (outcome.kind === 'offline') return { ok: false, message: KM_OFFLINE_MESSAGE, status: 0 };
  if (outcome.response.ok) return { ok: true, data: outcome.body as T };
  const record = (outcome.body && typeof outcome.body === 'object' ? outcome.body : {}) as { message?: unknown; code?: unknown };
  return {
    ok: false,
    message: typeof record.message === 'string' && record.message ? record.message : 'Midagi läks valesti. Proovi uuesti.',
    status: outcome.response.status,
    ...(typeof record.code === 'string' ? { code: record.code } : {})
  };
}

// Audit 19.12 R2/R3: a saved round must survive every failure that can pass —
// no internet, a server error (5xx), an expired family session (401), a
// refusal that a new session or device binding can lift (403), or a rate limit
// (429). Only the server's final answers about the round itself drop it: 400
// (invalid round), 409 (conflict) and 422 (unprocessable). The one 403 that is
// final is peek mode: a round a peeking parent played must never be saved
// later on the child's behalf. Resending is safe because the server counts
// each clientRoundId once.
const PERMANENT_STATUSES = new Set([400, 409, 422]);

export function isPermanentRejection(result: { ok: false; status: number; code?: string }) {
  return PERMANENT_STATUSES.has(result.status) || (result.status === 403 && result.code === PEEK_READ_ONLY_CODE);
}

export function createKorrutusmangClient(learner: KmLearner) {
  return {
    overview: () => send<KmOverview>(`/api/korrutusmang?player=${learner}`, { method: 'GET', cache: 'no-store' }, 0),
    finish: (body: KmFinishRequest) => send<KmFinishResponse>(`/api/korrutusmang/rounds?player=${learner}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }, RETRY_DELAYS_MS.length),
    // Also retried with the same clientRoundId: the server counts a duel round once.
    duel: (body: KmDuelRequest) => send<KmDuelResponse>(`/api/korrutusmang/duels?player=${learner}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }, RETRY_DELAYS_MS.length),
    companion: (companionId: string) => send<KmOverview>(`/api/korrutusmang/companion?player=${learner}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companionId })
    }, 0)
  };
}

export const parentKorrutusmangClient = {
  overview: () => send<KmParentOverview>('/api/parent/korrutusmang', { method: 'GET', cache: 'no-store' }, 0, 'parent_csrf'),
  change: (body: Record<string, unknown>) => send<KmParentOverview>('/api/parent/korrutusmang', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }, 0, 'parent_csrf')
};

/* ------------------------------------------------- rounds waiting offline */

// A round finished without internet is kept on the phone and sent again when
// the game opens or the connection comes back. The server counts each
// clientRoundId once, so sending twice is harmless.
export type KmPendingRound = { kind: 'finish'; body: KmFinishRequest } | { kind: 'duel'; body: KmDuelRequest };

const MAX_PENDING = 30;
const pendingKey = (learner: KmLearner) => `harjutaja-km-pending-${learner}`;

export function readPendingRounds(learner: KmLearner): KmPendingRound[] {
  try {
    const raw = window.localStorage.getItem(pendingKey(learner));
    const parsed = raw ? JSON.parse(raw) as unknown : [];
    return Array.isArray(parsed) ? parsed as KmPendingRound[] : [];
  } catch {
    return [];
  }
}

function writePendingRounds(learner: KmLearner, rounds: KmPendingRound[]) {
  try {
    if (rounds.length === 0) window.localStorage.removeItem(pendingKey(learner));
    else window.localStorage.setItem(pendingKey(learner), JSON.stringify(rounds.slice(-MAX_PENDING)));
  } catch { /* storage full or blocked: the round stays unsaved, as before */ }
}

export function keepPendingRound(learner: KmLearner, round: KmPendingRound) {
  const others = readPendingRounds(learner).filter((item) => item.body.clientRoundId !== round.body.clientRoundId);
  writePendingRounds(learner, [...others, round]);
}

export function dropPendingRound(learner: KmLearner, clientRoundId: string) {
  writePendingRounds(learner, readPendingRounds(learner).filter((item) => item.body.clientRoundId !== clientRoundId));
}

// Sends every waiting round in order. A round the server refuses for good
// (isPermanentRejection) is dropped so it cannot block the queue; any other
// failure keeps it and the rest for the next try. Returns the newest
// overview, or null when nothing was sent.
export async function flushPendingRounds(learner: KmLearner, client: Pick<ReturnType<typeof createKorrutusmangClient>, 'finish' | 'duel'>): Promise<KmOverview | null> {
  let overview: KmOverview | null = null;
  for (const round of readPendingRounds(learner)) {
    const response = round.kind === 'finish' ? await client.finish(round.body) : await client.duel(round.body);
    if (!response.ok && !isPermanentRejection(response)) break;
    dropPendingRound(learner, round.body.clientRoundId);
    if (response.ok) overview = response.data.overview;
  }
  return overview;
}
