import AnalogClockVisual from '@/app/components/AnalogClockVisual';
import { isKirsiAttempt } from '@/lib/history';
import { resolveCorrectAnswer, resolveCorrectOrder, shouldAppendUnit } from '@/lib/reviewAnswers';
import type { SavedReviewQuestion } from '@/app/components/AnswerReview';

// TEST FIXTURE ONLY. The question card exactly as /history/[id] drew it before
// the shared AnswerReview component (main bed8714), so AnswerReview.test.ts can
// prove the server page renders the same markup as before. Do not use in pages.

type Row = { learner?: string | null; subject?: string | null; topic?: string | null; category: string };
type Q = SavedReviewQuestion & { question: string };

function CountingHistoryGrid({ question }: { question: Q }) {
  if (question.type !== 'counting' || !question.emoji || !question.count) return null;
  return (
    <div className='counting-object-grid' aria-label={`${question.count} ${question.objectLabel ?? 'asja'}`}>
      {Array.from({ length: question.count }, (_, index) => <span key={index}>{question.emoji}</span>)}
    </div>
  );
}

function ClockHistoryVisual({ question }: { question: Q }) {
  if (question.clockHour == null || question.clockMinutes == null) return null;
  return (
    <div className='clock-question-visual'>
      <AnalogClockVisual hour={question.clockHour} minutes={question.clockMinutes} />
    </div>
  );
}

export function LegacyServerQuestion({ q, i, row }: { q: Q; i: number; row: Row }) {
  const isKirsi = isKirsiAttempt(row.category, row.learner);
  const isRemediation = row.subject === 'kordamine' || row.topic === 'kordamine' || row.category === 'Kordamine';
  const isEnglish = row.subject === 'inglise-keel';
  const isKirsiReading = row.learner === 'kirsi' && row.subject === 'lugemine';
  const isReading = row.subject === 'lugemine';
  const reviewCtx = { isReading, isKirsiReading, isEnglish, isKirsi };
  const order = resolveCorrectOrder(q);
  const correctChoiceAnswer = resolveCorrectAnswer(q, reviewCtx);
  const unit = shouldAppendUnit(q, reviewCtx) ? ` ${q.expectedUnit || ''}` : '';

  const isReadingPair = isKirsiReading && (q.image || q.question.includes('—'));
  const isEnglishPair = isEnglish && (q.estonian || q.question.includes('—'));
  return (
    <article key={q.id || `q-${i}`} className={q.isCorrect ? 'result-review-card correct' : 'result-review-card wrong'}>
      <p className='result-question'>{i + 1}. {isEnglishPair || isReadingPair ? q.question.replace('—', '↔') : q.question}</p>
      <CountingHistoryGrid question={q} />
      <ClockHistoryVisual question={q} />
      {q.kind === 'ordering'
        ? <div className='answer-review-grid'><p className='answer-line'><span>Sinu järjestus:</span> <strong>{q.userAnswer || '—'}</strong></p><p className='answer-line'><span>Õige järjestus:</span> <strong>{order || '—'}</strong></p></div>
        : <div className='answer-review-grid'><p className='answer-line'><span>Sinu vastus:</span> <strong>{q.userAnswer || '—'}{unit}</strong></p><p className='answer-line'><span>Õige vastus:</span> <strong>{correctChoiceAnswer}{unit}</strong></p></div>}
      <p className={q.isCorrect ? 'result-status correct' : 'result-status wrong'}>{q.isCorrect ? 'Õige' : 'Vale vastus'}</p>
      {(isReading || isRemediation) && q.text && (
        <div className='reading-history-detail'>
          <p>{q.text}</p>
          {(q.sourceAuthor || q.sourceTitle || q.sourceCollection) && <span>Allikas: {[q.sourceAuthor, q.sourceTitle ? `"${q.sourceTitle}"` : '', q.sourceCollection].filter(Boolean).join(', ')}</span>}
          {!q.isCorrect && q.evidenceText ? <p><strong>Tekstis oli kirjas:</strong> {q.evidenceText}</p> : null}
        </div>
      )}
      {q.explanation && <p className='answer-line'><span>Selgitus:</span> <strong>{q.explanation}</strong></p>}
    </article>
  );
}
