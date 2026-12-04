// The single answer comparison used by Kordamine. Client-safe (no `db`), so the
// screen that tells the child "Õige!" and the server that scores the session
// reach the same verdict. They used to normalize differently — the server folded
// diacritics, the browser did not — so an answer like "õ" could show as wrong on
// screen and still be counted correct in the saved result.
//
// Forgiving about case, surrounding whitespace and a decimal comma vs point.
// Not about \u00f5, \u00e4, \u00f6 and \u00fc: they are letters of their own, not decorated o, a
// and u. Folding them made Kordamine accept "A" for "\u00c4" and "uks" for "\u00fcks", so
// it could not practise exactly the letters a first-sound task is about.
// Composed and decomposed forms of the same letter are still one (NFC).

export function normalizeRemediationAnswer(value: unknown) {
  return String(value ?? '')
    .normalize('NFC')
    .trim()
    .toLocaleLowerCase('et')
    .replace(/\s+/g, ' ')
    .replace(',', '.');
}

export function remediationAnswerMatches(answer: unknown, correct: unknown) {
  return normalizeRemediationAnswer(answer) === normalizeRemediationAnswer(correct);
}
