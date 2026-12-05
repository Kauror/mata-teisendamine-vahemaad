// The browser side of the Korrutusmäng API. Online only, like Kaardimäng: a
// finish that cannot be sent is an honest 'offline' error. A finish lost in
// transit is retried with the SAME body (same clientRoundId), so the server
// counts it once.

import { csrfHeaders } from '@/lib/auth/client';
import { newActionId, RETRY_DELAYS_MS, sendWithRetry } from '@/lib/clientRequest';
import type { KmFinishRequest, KmFinishResponse, KmLearner, KmOverview } from '@/lib/korrutusmang/types';

export type KmResult<T> = { ok: true; data: T } | { ok: false; message: string };

export const KM_OFFLINE_MESSAGE = 'Korrutusmäng vajab internetiühendust. Kontrolli ühendust ja proovi uuesti.';

export { newActionId };

async function send<T>(url: string, init: RequestInit, retries: number): Promise<KmResult<T>> {
  const headers = csrfHeaders(init.headers, 'app_csrf');
  const outcome = await sendWithRetry((input, options) => fetch(input, options), url, { ...init, headers }, retries);
  if (outcome.kind === 'offline') return { ok: false, message: KM_OFFLINE_MESSAGE };
  if (outcome.response.ok) return { ok: true, data: outcome.body as T };
  const record = (outcome.body && typeof outcome.body === 'object' ? outcome.body : {}) as { message?: unknown };
  return { ok: false, message: typeof record.message === 'string' && record.message ? record.message : 'Midagi läks valesti. Proovi uuesti.' };
}

export function createKorrutusmangClient(learner: KmLearner) {
  return {
    overview: () => send<KmOverview>(`/api/korrutusmang?player=${learner}`, { method: 'GET', cache: 'no-store' }, 0),
    finish: (body: KmFinishRequest) => send<KmFinishResponse>(`/api/korrutusmang/rounds?player=${learner}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }, RETRY_DELAYS_MS.length)
  };
}
