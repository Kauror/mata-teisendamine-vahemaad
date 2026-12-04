// Browser-side request helpers shared by the online-only clients (Kaardimäng,
// textbook, English words test, kontrolltöö) — audit 4.12 P3. Framework-free
// so it can be unit-tested.

import { ACTION_ID_PATTERN } from '@/lib/textbook/api';

// A fresh retry key for one action. The server refuses a key that does not
// match ACTION_ID_PATTERN, so a generated one is always checked.
export function newActionId(): string {
  const fallback = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
  const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : fallback();
  return ACTION_ID_PATTERN.test(id) ? id : fallback();
}

// A response's JSON body, or the fallback when it has none or is not JSON.
export async function readResponseJson<T = unknown>(response: Response, fallback: T): Promise<unknown | T> {
  try {
    return await response.json();
  } catch {
    return fallback;
  }
}

export const RETRY_DELAYS_MS = [400, 900];

export type SendOutcome = { kind: 'response'; response: Response; body: unknown } | { kind: 'offline' };

// Sends one request. When it is lost in transit (fetch throws) it is repeated
// up to `retries` times with the SAME init — the same body and actionId — so
// the server applies the action at most once. A response, whatever its
// status, is returned with its JSON body (null when it has none).
export async function sendWithRetry(
  request: (input: string, init?: RequestInit) => Promise<Response>,
  url: string,
  init: RequestInit,
  retries: number
): Promise<SendOutcome> {
  for (let attempt = 0; ; attempt += 1) {
    let response: Response;
    try {
      response = await request(url, init);
    } catch {
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt] ?? 1200));
        continue;
      }
      return { kind: 'offline' };
    }
    return { kind: 'response', response, body: await readResponseJson(response, null) };
  }
}
