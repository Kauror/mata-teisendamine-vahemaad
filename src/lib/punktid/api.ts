// Punktid: what the server and the pages share — players, colours, routes and
// the shapes of the answers. No server code here.

import type { CaptureEvent, EndReason, Seat } from '@/lib/punktid/engine';

export type PunktidPlayer = 'kiur' | 'kirsi' | 'kaur' | 'kairi';
export const PUNKTID_PLAYERS: PunktidPlayer[] = ['kiur', 'kirsi', 'kaur', 'kairi'];
export const PUNKTID_NAMES: Record<PunktidPlayer, string> = { kiur: 'Kiur', kirsi: 'Kirsi', kaur: 'Kaur', kairi: 'Kairi' };

export function isPunktidPlayer(value: unknown): value is PunktidPlayer {
  return typeof value === 'string' && (PUNKTID_PLAYERS as string[]).includes(value);
}

// The pair key a family game is stored under: both ids, sorted.
export function pairKeyOf(a: PunktidPlayer, b: PunktidPlayer) {
  return [a, b].sort().join(':');
}

// The dot colours a player can pick. Each value is a CSS token in globals.css
// (--pk-dot-<id>); `contrast` is shown for the opponent when both players of
// a game picked the same colour.
export const PUNKTID_COLORS = ['blue', 'pink', 'green', 'orange', 'purple', 'red', 'teal', 'yellow'] as const;
export type PunktidColor = (typeof PUNKTID_COLORS)[number];
export const PUNKTID_COLOR_NAMES: Record<PunktidColor, string> = {
  blue: 'Sinine',
  pink: 'Roosa',
  green: 'Roheline',
  orange: 'Oranž',
  purple: 'Lilla',
  red: 'Punane',
  teal: 'Türkiis',
  yellow: 'Kollane'
};
const CONTRAST: Record<PunktidColor, PunktidColor> = {
  blue: 'orange',
  pink: 'teal',
  green: 'pink',
  orange: 'blue',
  purple: 'yellow',
  red: 'teal',
  teal: 'red',
  yellow: 'purple'
};
export const DEFAULT_COLORS: Record<PunktidPlayer, PunktidColor> = { kiur: 'blue', kirsi: 'pink', kaur: 'green', kairi: 'purple' };

export function isPunktidColor(value: unknown): value is PunktidColor {
  return typeof value === 'string' && (PUNKTID_COLORS as readonly string[]).includes(value);
}

// The colours a board shows for its two seats, from where `viewer` sits: the
// viewer keeps their own colour and a clashing opponent gets the contrast. A
// viewer outside the game keeps seat 0's colour.
export function boardColors(colors: [PunktidColor, PunktidColor], viewerSeat: Seat | null): [PunktidColor, PunktidColor] {
  if (colors[0] !== colors[1]) return colors;
  return viewerSeat === 1 ? [CONTRAST[colors[0]], colors[1]] : [colors[0], CONTRAST[colors[1]]];
}

export const PUNKTID_MODES = ['endless', 'target'] as const;
export type PunktidMode = (typeof PUNKTID_MODES)[number];
export const TARGET_MIN = 1;
export const TARGET_MAX = 999;
export const POLL_MS = 4000;

export const END_REASON_LABELS: Record<EndReason, string> = {
  target: 'eesmärk täis',
  passes: 'kaks passi',
  full: 'laud täis',
  surrender: 'alla andnud'
};

// Where a Punktid page runs: the parent area (/vanem/punktid, any seat, a
// parent session) or a child's own page (/kiur/punktid, /kirsi/punktid, the
// family session, that child's seat only).
export type PunktidScope = 'parent' | 'child';
export type ChildPunktidPlayer = 'kiur' | 'kirsi';
export const CHILD_PUNKTID_PLAYERS: ChildPunktidPlayer[] = ['kiur', 'kirsi'];

export function isChildPunktidPlayer(value: unknown): value is ChildPunktidPlayer {
  return value === 'kiur' || value === 'kirsi';
}

// The child whose Punktid page this path is, or null for any other page.
export function childSeatOfPath(pathname: string): ChildPunktidPlayer | null {
  const match = /^\/(kiur|kirsi)\/punktid(?:\/|$)/u.exec(pathname);
  return match && isChildPunktidPlayer(match[1]) ? match[1] : null;
}

// In the browser the scope follows the page, so the dashboard and the board
// need no prop for it; on the server it is the parent's.
export function currentPunktidScope(): PunktidScope {
  if (typeof window === 'undefined') return 'parent';
  return childSeatOfPath(window.location.pathname) ? 'child' : 'parent';
}

const apiBase = (scope: PunktidScope) => (scope === 'child' ? '/api/punktid' : '/api/parent/punktid');

export const PUNKTID_API = {
  dashboard: (seat: PunktidPlayer, scope = currentPunktidScope()) => `${apiBase(scope)}?seat=${seat}`,
  games: (seat: PunktidPlayer, scope = currentPunktidScope()) => `${apiBase(scope)}/games?seat=${seat}`,
  game: (seat: PunktidPlayer, gameId: string, since?: number, scope = currentPunktidScope()) =>
    `${apiBase(scope)}/games/${encodeURIComponent(gameId)}?seat=${seat}${since === undefined ? '' : `&since=${since}`}`,
  move: (seat: PunktidPlayer, gameId: string, scope = currentPunktidScope()) => `${apiBase(scope)}/games/${encodeURIComponent(gameId)}/moves?seat=${seat}`,
  color: (seat: PunktidPlayer, scope = currentPunktidScope()) => `${apiBase(scope)}/color?seat=${seat}`,
  // The red dot: how many running games wait for a move. The child asks for
  // its own seat; the parent area for everyone at once.
  childWaiting: (seat: ChildPunktidPlayer) => `/api/punktid/waiting?seat=${seat}`,
  parentWaiting: () => '/api/parent/punktid/waiting'
};

export const PUNKTID_PAGES = {
  dashboard: (seat?: PunktidPlayer, scope = currentPunktidScope()) => {
    if (scope === 'child' && isChildPunktidPlayer(seat)) return `/${seat}/punktid`;
    return seat ? `/vanem/punktid?seat=${seat}` : '/vanem/punktid';
  },
  game: (gameId: string, seat: PunktidPlayer, scope = currentPunktidScope()) => {
    if (scope === 'child' && isChildPunktidPlayer(seat)) return `/${seat}/punktid/${encodeURIComponent(gameId)}`;
    return `/vanem/punktid/${encodeURIComponent(gameId)}?seat=${seat}`;
  }
};

export const GAME_ID_PATTERN = /^pk_[0-9a-f-]{36}$/u;

export type PunktidErrorCode = 'invalid_request' | 'not_found' | 'forbidden' | 'pair_busy' | 'stale' | 'rule';
export const PUNKTID_ERROR_STATUS: Record<PunktidErrorCode, number> = {
  invalid_request: 400,
  not_found: 404,
  forbidden: 403,
  pair_busy: 409,
  stale: 409,
  rule: 422
};

export type GameSummary = {
  id: string;
  players: [PunktidPlayer, PunktidPlayer];
  // The seat the caller sits in, or null when they are not in the game.
  mySeat: Seat | null;
  opponent: PunktidPlayer | null;
  mode: PunktidMode;
  target: number | null;
  status: 'running' | 'finished';
  turn: Seat;
  myTurn: boolean;
  moveCount: number;
  scores: [number, number];
  startedAt: string;
  lastMoveAt: string | null;
  finishedAt: string | null;
  winnerSeat: Seat | null;
  endReason: EndReason | null;
};

export type ScoreLine = {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  captured: number;
  // Largest winning margin, in dots; null with no win.
  biggestWin: number | null;
};

export type PairScore = { pair: [PunktidPlayer, PunktidPlayer]; lines: [ScoreLine, ScoreLine] };

export type DashboardResponse = {
  seat: PunktidPlayer;
  colors: Record<PunktidPlayer, PunktidColor>;
  running: GameSummary[];
  // Members the seat has no running game with.
  challengeable: PunktidPlayer[];
  scoreboard: {
    players: Array<{ player: PunktidPlayer; line: ScoreLine }>;
    pairs: PairScore[];
  };
  finished: GameSummary[];
};

export type GameView = GameSummary & {
  size: number;
  cells: string;
  captures: CaptureEvent[];
  lastDot: { x: number; y: number; seat: Seat } | null;
  colors: [PunktidColor, PunktidColor];
};

export type GameResponse = { game: GameView } | { unchanged: true; moveCount: number };
export type PunktidErrorResponse = { code: PunktidErrorCode; message: string; game?: GameView };

export type ChildWaitingResponse = { count: number };
export type ParentWaitingResponse = { counts: Record<PunktidPlayer, number> };
