// How a child's numbers (⭐ stars, 🔥 streak, 🏆 trophies) read before they are
// known (audit 4.12 #20). A 0 while the request is still running, or after it
// failed, looks exactly like a real zero: a child who has 40 stars sees ⭐ 0.
// Unknown numbers show a dash instead, and the tooltip says why.

export const METRIC_PLACEHOLDER = '–';

// 'loading': the request is still running. 'unavailable': it failed and there
// is no stored copy to show.
export type UnknownMetric = 'loading' | 'unavailable';

export function metricText(value: number | null | undefined, format: (value: number) => string = String) {
  return typeof value === 'number' && Number.isFinite(value) ? format(value) : METRIC_PLACEHOLDER;
}

export function unknownMetricLabel(state: UnknownMetric) {
  return state === 'loading' ? 'Laadin…' : 'Seda ei saanud praegu laadida. Kontrolli internetiühendust.';
}

// The tooltip for a number: its own sentence when known, otherwise why not.
export function metricLabel(value: number | null | undefined, known: (value: number) => string, state: UnknownMetric) {
  return typeof value === 'number' && Number.isFinite(value) ? known(value) : unknownMetricLabel(state);
}

// The home card's "Viimati" line when there is no exercise to name.
export function lastActivityFallback(state: 'loading' | 'ok' | 'failed') {
  if (state === 'loading') return 'laadin…';
  if (state === 'failed') return 'ei saanud laadida';
  return 'pole veel harjutanud';
}
