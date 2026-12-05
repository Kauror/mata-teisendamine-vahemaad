'use client';

import { useMemo, useState } from 'react';
import { KM_HEARTS, gradeRound } from '@/lib/korrutusmang/rules';
import { generateRound } from '@/lib/korrutusmang/worlds';
import type { KmAnswer, KmLevel, KmRoundResult } from '@/lib/korrutusmang/types';
import KmVisualView from './KmVisualView';

type Feedback = { correct: boolean; given: string } | null;

const PRAISE = ['Tubli!', 'Väga hea!', 'Super!', 'Õige!', 'Hästi tehtud!'];
const COMFORT = ['Pole hullu!', 'Proovime koos!', 'Vaata, kuidas see käib:'];

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'] as const;

// One round of a level. Questions come from the seed; a wrong answer costs a
// heart, shows the solution, and the question comes back at the end. The
// round ends when the queue is empty (won) or the hearts run out (lost).
export default function KmPlay({ level, seed, onDone, onQuit }: {
  level: KmLevel;
  seed: number;
  onDone: (answers: KmAnswer[], result: KmRoundResult) => void;
  onQuit: () => void;
}) {
  const questions = useMemo(() => generateRound(level.id, seed), [level.id, seed]);
  const [queue, setQueue] = useState<number[]>(() => questions.map((_, index) => index));
  const [answers, setAnswers] = useState<KmAnswer[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [typed, setTyped] = useState('');
  const [showWhy, setShowWhy] = useState(false);

  const current = queue[0];
  const question = questions[current];
  const wrong = answers.filter((item) => questions[item.questionIndex].answer !== item.answer).length;
  const hearts = Math.max(0, KM_HEARTS - wrong);
  const solved = questions.length - queue.length;

  const submit = (given: string) => {
    if (feedback || !given) return;
    const next = [...answers, { questionIndex: current, answer: given }];
    setAnswers(next);
    setFeedback({ correct: given === question.answer, given });
    setShowWhy(given !== question.answer);
  };

  const proceed = () => {
    if (!feedback) return;
    const nextQueue = feedback.correct ? queue.slice(1) : [...queue.slice(1), current];
    const result = gradeRound(questions, answers);
    if (nextQueue.length === 0 || result.wrong >= KM_HEARTS) {
      onDone(answers, result);
      return;
    }
    setQueue(nextQueue);
    setFeedback(null);
    setTyped('');
    setShowWhy(false);
  };

  const press = (key: typeof KEYPAD[number]) => {
    if (feedback) return;
    if (key === '⌫') setTyped((value) => value.slice(0, -1));
    else if (key === 'OK') submit(typed);
    else setTyped((value) => (value.length < 4 ? `${value}${key}` : value));
  };

  return (
    <section className='kmg-play' aria-label={level.title}>
      <header className='kmg-play-top'>
        <button type='button' className='kmg-quit' onClick={onQuit} aria-label='Lõpeta voor'>✕</button>
        <progress className='kmg-progress' max={questions.length} value={solved} aria-label='Lahendatud ülesanded' />
        <span className='kmg-hearts' aria-label={`Südameid alles: ${hearts}`}>
          {Array.from({ length: KM_HEARTS }, (_, index) => <span key={index}>{index < hearts ? '❤️' : '🤍'}</span>)}
        </span>
      </header>

      <div className='kmg-question' key={`${current}-${answers.length - (feedback ? 1 : 0)}`} data-feedback={feedback ? (feedback.correct ? 'right' : 'wrong') : 'none'}>
        {question.visual ? <KmVisualView visual={question.visual} /> : null}
        <p className='kmg-prompt'>{question.prompt}</p>
      </div>

      {question.input === 'choice' ? (
        <div className='kmg-options'>
          {question.options.map((option) => {
            const state = feedback
              ? option === question.answer ? 'right' : option === feedback.given ? 'wrong' : 'idle'
              : 'idle';
            return (
              <button key={option} type='button' className='kmg-option' data-state={state} disabled={Boolean(feedback)} onClick={() => submit(option)}>
                {option}
              </button>
            );
          })}
        </div>
      ) : (
        <div className='kmg-typed-wrap'>
          <output className='kmg-typed' data-state={feedback ? (feedback.correct ? 'right' : 'wrong') : 'idle'} aria-live='polite'>{typed || ' '}</output>
          <div className='kmg-keypad'>
            {KEYPAD.map((key) => (
              <button key={key} type='button' className='kmg-key' data-key={key === 'OK' ? 'ok' : key === '⌫' ? 'back' : 'digit'} disabled={Boolean(feedback) || (key === 'OK' && !typed)} onClick={() => press(key)} aria-label={key === '⌫' ? 'Kustuta' : key === 'OK' ? 'Kontrolli' : key}>
                {key}
              </button>
            ))}
          </div>
        </div>
      )}

      {feedback ? (
        <div className='kmg-feedback' data-correct={feedback.correct} role='status'>
          <div className='kmg-mascot-row'>
            <span className='kmg-mascot' aria-hidden='true'>🦊</span>
            <p className='kmg-feedback-title'>
              <span className='kmg-feedback-cheer'>{feedback.correct ? PRAISE[answers.length % PRAISE.length] : COMFORT[answers.length % COMFORT.length]}</span>
              {feedback.correct ? null : <span className='kmg-feedback-answer'>Õige vastus on {question.answer}</span>}
            </p>
          </div>
          {showWhy ? (
            <dl className='kmg-why'>
              <dt>Mida küsitakse?</dt><dd>{question.explanation.what}</dd>
              <dt>Kuidas lahendada?</dt><dd>{question.explanation.how}</dd>
              <dt>Miks see nii on?</dt><dd>{question.explanation.why}</dd>
            </dl>
          ) : (
            <button type='button' className='kmg-why-button' onClick={() => setShowWhy(true)}>Miks?</button>
          )}
          {!feedback.correct ? <p className='kmg-feedback-note'>See ülesanne tuleb hiljem uuesti.</p> : null}
          <button type='button' className='kmg-next' onClick={proceed}>Edasi</button>
        </div>
      ) : null}
    </section>
  );
}
