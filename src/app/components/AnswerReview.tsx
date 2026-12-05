import type { ReactNode } from 'react';
import AnalogClockVisual from '@/app/components/AnalogClockVisual';
import LogicVisualView from '@/app/components/logic/LogicVisualView';
import {
  resolveCorrectAnswer,
  resolveCorrectOrder,
  resolveUserAnswer,
  shouldAppendUnit,
  type ReviewContext,
  type ReviewQuestion
} from '@/lib/reviewAnswers';

// The one answer-review card. Every result screen draws its questions through
// it: the server history page (/history/[id]), the offline history page
// (/history/offline), the local result screen (/tulemus) and the Kordamine
// result. Before, each had its own copy and only the server page drew the
// clock, the counted objects and the reading text, so the same result looked
// different depending on where it was opened (audit 4.12 #17).
//
// No hooks and no 'use client': it renders inside server and client pages.

export type AnswerLine = { label: string; value: ReactNode };

export function AnswerReviewCard({
  index,
  prompt,
  isCorrect,
  visual,
  lines,
  details,
  explanation
}: {
  index: number;
  prompt: ReactNode;
  isCorrect: boolean;
  // Drawn between the question and the answers (clock, objects, picture…).
  visual?: ReactNode;
  lines: AnswerLine[];
  // Drawn under the verdict (the reading text and its source).
  details?: ReactNode;
  explanation?: string;
}) {
  return (
    <article className={isCorrect ? 'result-review-card correct' : 'result-review-card wrong'}>
      <p className='result-question'>{index + 1}. {prompt}</p>
      {visual}
      <div className='answer-review-grid'>
        {lines.map((line) => <p key={line.label} className='answer-line'><span>{`${line.label}:`}</span> <strong>{line.value}</strong></p>)}
      </div>
      <p className={isCorrect ? 'result-status correct' : 'result-status wrong'}>{isCorrect ? 'Õige' : 'Vale vastus'}</p>
      {details}
      {explanation && <p className='answer-line'><span>Selgitus:</span> <strong>{explanation}</strong></p>}
    </article>
  );
}

export function CountingObjects({ emoji, count, objectLabel }: { emoji?: string; count?: number; objectLabel?: string }) {
  if (!emoji || !count) return null;
  return (
    <div className='counting-object-grid' aria-label={`${count} ${objectLabel ?? 'asja'}`}>
      {Array.from({ length: count }, (_, index) => <span key={index}>{emoji}</span>)}
    </div>
  );
}

export function ClockFace({ hour, minutes }: { hour?: number; minutes?: 0 | 15 | 30 | 45 }) {
  if (hour == null || minutes == null) return null;
  return (
    <div className='clock-question-visual'>
      <AnalogClockVisual hour={hour} minutes={minutes} />
    </div>
  );
}

// A saved question as stored in attempts.questions. The extra fields are the
// reading text and its source, which only reading and Kordamine store.
export type SavedReviewQuestion = ReviewQuestion & {
  sourceAuthor?: string;
  sourceTitle?: string;
  sourceCollection?: string;
  evidenceText?: string;
};

// One saved question of an attempt, drawn the way /history/[id] always drew it.
// `answerFallbacks` lets the screens that read the phone's own copy also show
// selectedWord/selectedAnswer when userAnswer is empty (as they did before);
// the server page keeps showing userAnswer alone.
export function SavedQuestionReview({
  question: q,
  index,
  ctx,
  answerFallbacks = true
}: {
  question: SavedReviewQuestion;
  index: number;
  ctx: ReviewContext;
  answerFallbacks?: boolean;
}) {
  const text = q.question ?? '';
  const isReadingPair = ctx.isKirsiReading && (q.image || text.includes('—'));
  const isEnglishPair = ctx.isEnglish && (q.estonian || text.includes('—'));
  const prompt = q.question == null ? 'Küsimus' : isEnglishPair || isReadingPair ? text.replace('—', '↔') : text;
  const userAnswer = (answerFallbacks ? resolveUserAnswer(q) : q.userAnswer) || '—';
  const unit = shouldAppendUnit(q, ctx) ? ` ${q.expectedUnit || ''}` : '';
  const lines: AnswerLine[] = q.kind === 'ordering'
    ? [
      { label: 'Sinu järjestus', value: userAnswer },
      { label: 'Õige järjestus', value: resolveCorrectOrder(q) || '—' }
    ]
    : [
      { label: 'Sinu vastus', value: <>{userAnswer}{unit}</> },
      { label: 'Õige vastus', value: <>{resolveCorrectAnswer(q, ctx)}{unit}</> }
    ];
  const source = [q.sourceAuthor, q.sourceTitle ? `"${q.sourceTitle}"` : '', q.sourceCollection].filter(Boolean).join(', ');

  return (
    <AnswerReviewCard
      index={index}
      prompt={prompt}
      isCorrect={Boolean(q.isCorrect)}
      visual={(
        <>
          {q.type === 'counting' ? <CountingObjects emoji={q.emoji} count={q.count} objectLabel={q.objectLabel} /> : null}
          <ClockFace hour={q.clockHour} minutes={q.clockMinutes} />
          {q.logicVisual ? <LogicVisualView visual={q.logicVisual} revealed answer={resolveCorrectAnswer(q, ctx)} /> : null}
        </>
      )}
      lines={lines}
      details={(ctx.isReading || ctx.isRemediation) && q.text ? (
        <div className='reading-history-detail'>
          <p>{q.text}</p>
          {source && <span>Allikas: {source}</span>}
          {!q.isCorrect && q.evidenceText ? <p><strong>Tekstis oli kirjas:</strong> {q.evidenceText}</p> : null}
        </div>
      ) : null}
      explanation={q.explanation}
    />
  );
}
