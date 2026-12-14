import type { DatabaseConnection } from '@/lib/db';
import type { VocabMistake } from '@/lib/server/vocabulary/sessions';

// The full rounds of a vocabulary test that did not pass, with the words the
// child got wrong in each. A passed test is one history row whose questions are
// the passing round; the rounds before it would otherwise be lost from view.
// Read from the stored events, so it works for tests taken before this existed.

export type VocabFailedRound = { round: number; correct: number; total: number; mistakes: VocabMistake[] };

export function vocabFailedRoundsForAttempt(db: DatabaseConnection, attemptId: number): VocabFailedRound[] {
  const session = db.prepare("SELECT id FROM english_vocab_sessions WHERE attemptId = ? AND mode = 'test'").get(attemptId) as { id: string } | undefined;
  if (!session) return [];
  const rounds = db.prepare(`
    SELECT roundNumber, correct, total FROM english_vocab_test_rounds
    WHERE sessionId = ? AND kind = 'full' AND passed = 0
    ORDER BY roundNumber
  `).all(session.id) as Array<{ roundNumber: number; correct: number; total: number }>;
  if (rounds.length === 0) return [];
  const wrong = db.prepare(`
    SELECT e.roundNumber, e.wordId, e.answer, e.expected, w.estonian
    FROM english_vocab_events e
    LEFT JOIN english_vocab_words w ON w.id = e.wordId
    WHERE e.sessionId = ? AND e.phase = 'full' AND e.correct = 0
    ORDER BY e.id
  `).all(session.id) as Array<{ roundNumber: number; wordId: string; answer: string | null; expected: string; estonian: string | null }>;
  return rounds.map((round) => ({
    round: round.roundNumber,
    correct: round.correct,
    total: round.total,
    mistakes: wrong
      .filter((event) => event.roundNumber === round.roundNumber)
      .map((event) => ({ wordId: event.wordId, estonian: event.estonian ?? '', answer: event.answer ?? '', expected: event.expected }))
  }));
}
