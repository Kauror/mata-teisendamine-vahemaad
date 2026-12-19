import { END_REASON_LABELS, PUNKTID_NAMES, type GameSummary, type PunktidPlayer } from '@/lib/punktid/api';

// Estonian text for the Punktid screens, kept apart so it can be tested.

export const OF_NAME: Record<PunktidPlayer, string> = { kiur: 'Kiuri', kirsi: 'Kirsi', kaur: 'Kauri', kairi: 'Kairi' };
export const WITH_NAME: Record<PunktidPlayer, string> = { kiur: 'Kiuriga', kirsi: 'Kirsiga', kaur: 'Kauriga', kairi: 'Kairiga' };

export function modeLabel(game: Pick<GameSummary, 'mode' | 'target'>) {
  return game.mode === 'target' && game.target ? `kuni ${game.target} punktini` : 'lõputu';
}

const timeFormat = new Intl.DateTimeFormat('et-EE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Tallinn' });
const dayFormat = new Intl.DateTimeFormat('et-EE', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Tallinn' });

export function whenLabel(iso: string | null) {
  return iso ? timeFormat.format(new Date(iso)) : '';
}

export function dayLabel(iso: string | null) {
  return iso ? dayFormat.format(new Date(iso)) : '';
}

// "Kiur võitis 12 : 7 (kaks passi)", from the finished game's point of view.
export function resultLabel(game: GameSummary) {
  const score = `${game.scores[0]} : ${game.scores[1]}`;
  const how = game.endReason ? END_REASON_LABELS[game.endReason] : '';
  if (game.winnerSeat === null) return `Viik ${score}${how ? ` (${how})` : ''}`;
  return `${PUNKTID_NAMES[game.players[game.winnerSeat]]} võitis ${score}${how ? ` (${how})` : ''}`;
}
