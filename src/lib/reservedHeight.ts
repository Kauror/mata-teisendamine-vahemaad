// Keeps the exercise grid on the child's home page where it first appears.
//
// Everything above the grid — the points card, the timetable, today's tasks and
// "Koolis tulemas" — arrives after the document: none of it is in the cached
// HTML (see childPageData.ts), and the timetable needs the device's clock. Each
// arrival used to push the grid down, so a tap meant for one exercise card
// could land on another (audit 4.12 #19).
//
// The heights cannot be known when the document is rendered, so the page
// remembers them: once the blocks above the grid have settled, their height is
// stored per child, and on the next visit a tiny inline script reserves that
// much space before the first paint (it runs while the HTML is parsed, before
// any React code). The reservation is released once the blocks have settled
// again, and the new height is stored for the next visit.

export const RESERVE_STORAGE_PREFIX = 'harjutaja:home-reserve:';
// No size change for this long means the blocks above the grid have settled.
export const RESERVE_SETTLE_MS = 1200;
// Never hold a reservation longer than this, whatever is still loading.
export const RESERVE_MAX_HOLD_MS = 8000;
// A stored height outside this range is treated as garbage.
const MAX_RESERVE_PX = 4000;
// On a first visit nothing is stored yet, and the grid still jumped as the
// blocks above it arrived (layout shift 0.107 on /kiur, speed audit 19.12).
// This much is always there on a phone (the child's card and the start of
// today's tasks); the real height is stored once the blocks have settled.
export const FIRST_VISIT_RESERVE_PX = 300;

export function reserveStorageKey(learner: string) {
  return `${RESERVE_STORAGE_PREFIX}${learner}`;
}

// The stored height as a whole number of pixels, the first-visit default when
// nothing is stored, or null when the stored value is not believable.
export function parseReserve(raw: string | null | undefined): number | null {
  if (raw == null || raw === '') return FIRST_VISIT_RESERVE_PX;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_RESERVE_PX) return null;
  return Math.round(value);
}

// The inline script that applies the reservation during HTML parsing. It sets
// min-height on its own parent element. Kept in step with parseReserve (the
// unit test runs both against the same values).
export function reserveScript(storageKey: string) {
  return `(function(){try{var n=document.currentScript&&document.currentScript.parentNode,r=localStorage.getItem(${JSON.stringify(storageKey)}),h=r===null||r===''?${FIRST_VISIT_RESERVE_PX}:Number(r);if(n&&isFinite(h)&&h>0&&h<=${MAX_RESERVE_PX})n.style.minHeight=Math.round(h)+'px'}catch(e){}})();`;
}
