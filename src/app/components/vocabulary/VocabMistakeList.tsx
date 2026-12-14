import type { VocabMistake } from '@/lib/server/vocabulary/sessions';

// The words a vocabulary test round got wrong: the Estonian word, what the
// child typed and the right answer. No hooks: drawn on the client result
// screen and on the server history page alike.
export function VocabMistakeList({ mistakes, title }: { mistakes: VocabMistake[]; title: string }) {
  if (mistakes.length === 0) return null;
  return (
    <section className='vocab-mistakes' aria-label={title}>
      <h2 className='vocab-mistakes-title'>{title}</h2>
      <ul className='vocab-mistake-list'>
        {mistakes.map((mistake) => (
          <li key={mistake.wordId} className='vocab-mistake'>
            <span className='vocab-mistake-word' lang='et'>{mistake.estonian}</span>
            <span className='vocab-mistake-answer'>Sinu vastus: <s lang='en'>{mistake.answer.trim() || '—'}</s></span>
            <span className='vocab-mistake-expected'>Õige: <strong lang='en'>{mistake.expected}</strong></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
