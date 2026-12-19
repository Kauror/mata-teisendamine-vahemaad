'use client';

import { csrfHeaders } from '@/lib/auth/client';
import { newActionId, RETRY_DELAYS_MS, sendWithRetry } from '@/lib/clientRequest';
import {
  childSeatOfPath,
  currentPunktidScope,
  isPunktidPlayer,
  PUNKTID_API,
  type ChildPunktidPlayer,
  type ChildWaitingResponse,
  type DashboardResponse,
  type GameResponse,
  type GameView,
  type PunktidColor,
  type PunktidErrorResponse,
  type PunktidMode,
  type ParentWaitingResponse,
  type PunktidPlayer
} from '@/lib/punktid/api';
import type { PunktidMove } from '@/lib/punktid/engine';

// Browser side of Punktid. Moves need a connection: a move lost in transit
// is resent with the same actionId, so the server applies it once. The page
// decides the scope: a child's own page talks to /api/punktid with the family
// CSRF token, the parent area to /api/parent/punktid with the parent's.

export type ClientError = { code: string; status: number; message: string; game?: GameView };
export type Result<T> = { ok: true; data: T } | { ok: false; error: ClientError };

export const OFFLINE_MESSAGE = 'Punktid vajab internetiühendust. Laud on seni ainult vaatamiseks.';

async function send<T>(url: string, init: RequestInit, retries: number): Promise<Result<T>> {
  const outcome = await sendWithRetry((input, options) => fetch(input, options), url, { ...init, headers: csrfHeaders(init.headers, currentPunktidScope() === 'child' ? 'app_csrf' : 'parent_csrf') }, retries);
  if (outcome.kind === 'offline') return { ok: false, error: { code: 'offline', status: 0, message: OFFLINE_MESSAGE } };
  const { response, body } = outcome;
  if (response.ok) return { ok: true, data: body as T };
  const record = (body && typeof body === 'object' ? body : {}) as Partial<PunktidErrorResponse>;
  return {
    ok: false,
    error: {
      code: typeof record.code === 'string' ? record.code : 'unknown',
      status: response.status,
      message: typeof record.message === 'string' && record.message ? record.message : 'Midagi läks valesti. Proovi uuesti.',
      ...(record.game ? { game: record.game } : {})
    }
  };
}

const get = <T,>(url: string) => send<T>(url, { method: 'GET', cache: 'no-store' }, 0);
const post = <T,>(url: string, body: unknown) =>
  send<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, RETRY_DELAYS_MS.length);

export const punktidClient = {
  dashboard: (seat: PunktidPlayer) => get<DashboardResponse>(PUNKTID_API.dashboard(seat)),
  start: (seat: PunktidPlayer, opponent: PunktidPlayer, mode: PunktidMode, target: number | null) =>
    post<{ game: GameView }>(PUNKTID_API.games(seat), { opponent, mode, target, actionId: newActionId() }),
  game: (seat: PunktidPlayer, gameId: string, since?: number) => get<GameResponse>(PUNKTID_API.game(seat, gameId, since)),
  move: (seat: PunktidPlayer, gameId: string, move: PunktidMove, moveCount: number) =>
    post<{ game: GameView }>(PUNKTID_API.move(seat, gameId), { move, moveCount, actionId: newActionId() }),
  color: (seat: PunktidPlayer, color: PunktidColor) => post<DashboardResponse>(PUNKTID_API.color(seat), { color }),
  childWaiting: (seat: ChildPunktidPlayer) => get<ChildWaitingResponse>(PUNKTID_API.childWaiting(seat)),
  parentWaiting: () => get<ParentWaitingResponse>(PUNKTID_API.parentWaiting())
};

const SEAT_KEY = 'punktid-seat';

// The seat: on a child's page always that child; in the parent area ?seat=
// first, then the last one used.
export function initialSeat(fromUrl: string | null): PunktidPlayer {
  const child = typeof window === 'undefined' ? null : childSeatOfPath(window.location.pathname);
  if (child) return child;
  if (isPunktidPlayer(fromUrl)) return fromUrl;
  try {
    const stored = window.localStorage.getItem(SEAT_KEY);
    if (isPunktidPlayer(stored)) return stored;
  } catch {
    // Private mode: no memory, the default seat.
  }
  return 'kaur';
}

export function rememberSeat(seat: PunktidPlayer) {
  if (currentPunktidScope() === 'child') return;
  try {
    window.localStorage.setItem(SEAT_KEY, seat);
  } catch {
    // Not remembered; harmless.
  }
}
