'use client';

import { useEffect, useRef, useState } from 'react';
import { KM_HEARTS, gradeRound } from '@/lib/korrutusmang/rules';
import type { KmAnswer, KmDuelView, KmQuestion, KmRoundResult } from '@/lib/korrutusmang/types';
import KmVisualView from './KmVisualView';

type Feedback = { correct: boolean; given: string; quick: boolean } | null;

const PRAISE = ['Tubli!', 'Väga hea!', 'Super!', 'Õige!', 'Hästi tehtud!'];
const COMFORT = ['Pole hullu!', 'Juhtub ka parimatega!', 'Järgmine kord läheb paremini!'];

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'] as const;

export type KmPlayMode =
  | { kind: 'level' }
  // A duel: every question once, no hearts. `ghost` is the sibling's run to race.
  | { kind: 'duel'; rivalName: string; ghost: KmDuelView['ghost'] | null };

// One round. In a level a wrong answer costs a heart, shows the solution and
// the question comes back at the end; the round ends when the queue is empty
// (won) or the hearts run out (lost). In a duel each question is asked once.
// Each answer carries how long the child thought (ms), for the gentle ⚡.
export default function KmPlay({ title, questions, mode, companion, speedSeconds, onDone, onQuit }: {
  title: string;
  questions: KmQuestion[];
  mode: KmPlayMode;
  companion: string;
  speedSeconds: number;
  onDone: (answers: KmAnswer[], result: KmRoundResult) => void;
  onQuit: () => void;
}) {
  const duel = mode.kind === 'duel' ? mode : null;
  const [queue, setQueue] = useState<number[]>(() => questions.map((_, index) => index));
  const [answers, setAnswers] = useState<KmAnswer[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [typed, setTyped] = useState('');
  const [showWhy, setShowWhy] = useState(false);
  const shownAt = useRef(Date.now());
  // Thinking time so far (duel clock): the answers' ms plus the open question.
  const [clock, setClock] = useState(0);

  const current = queue[0];
  const question = questions[current];
  const wrong = answers.filter((item) => questions[item.questionIndex].answer !== item.answer).length;
  const hearts = Math.max(0, KM_HEARTS - wrong);
  const solved = questions.length - queue.length;
  const thought = answers.reduce((sum, item) => sum + (item.ms ?? 0), 0);

  useEffect(() => {
    if (!duel?.ghost || feedback) return undefined;
    const timer = window.setInterval(() => setClock(thought + Date.now() - shownAt.current), 250);
    return () => window.clearInterval(timer);
  }, [duel, feedback, thought]);

  const submit = (given: string) => {
    if (feedback || !given) return;
    const ms = Date.now() - shownAt.current;
    const correct = given === question.answer;
    const firstTime = !answers.some((item) => item.questionIndex === current);
    const next = [...answers, { questionIndex: current, answer: given, ms }];
    setAnswers(next);
    setClock(thought + ms);
    setFeedback({ correct, given, quick: correct && firstTime && speedSeconds > 0 && ms <= speedSeconds * 1000 });
    setShowWhy(!correct);
  };

  const proceed = () => {
    if (!feedback) return;
    if (duel) {
      const nextQueue = queue.slice(1);
      if (nextQueue.length === 0) {
        const right = answers.filter((item) => questions[item.questionIndex].answer === item.answer).length;
        onDone(answers, { total: questions.length, firstTryCorrect: right, wrong: answers.length - right, finished: true, crowns: 0 });
        return;
      }
      setQueue(nextQueue);
    } else {
      const nextQueue = feedback.correct ? queue.slice(1) : [...queue.slice(1), current];
      const result = gradeRound(questions, answers);
      if (nextQueue.length === 0 || result.wrong >= KM_HEARTS) {
        onDone(answers, result);
        return;
      }
      setQueue(nextQueue);
    }
    shownAt.current = Date.now();
    setFeedback(null);
    setTyped('');
    setShowWhy(false);
  };

  const press = (key: typeof KEYPAD[number]) => {
    if (feedback) return;
    if (key === '⌫') setTyped((value) => value.slice(0, -1));
    else if (key === 'OK') submit(typed);
    else setTyped((value) => (value.length < 5 ? `${value}${key}` : value));
  };

  const ghostDone = duel?.ghost ? duel.ghost.filter((item) => item.at * 1000 <= clock).length : 0;

  return (
    <section className='kmg-play' aria-label={title}>
      <header className='kmg-play-top'>
        <button type='button' className='kmg-quit' onClick={onQuit} aria-label='Lõpeta voor'>✕</button>
        <progress className='kmg-progress' max={questions.length} value={solved} aria-label='Lahendatud ülesanded' />
        {duel ? (
          <span className='kmg-duel-tag'>⚔️ Duell</span>
        ) : (
          <span className='kmg-hearts' aria-label={`Südameid alles: ${hearts}`}>
            {Array.from({ length: KM_HEARTS }, (_, index) => <span key={index}>{index < hearts ? '❤️' : '🤍'}</span>)}
          </span>
        )}
      </header>

      {duel?.ghost ? (
        <div className='kmg-ghost' aria-label={`${duel.rivalName} oli samal ajal ${ghostDone}. ülesande juures`}>
          <span className='kmg-ghost-name'>👻 {duel.rivalName}</span>
          <progress className='kmg-ghost-bar' max={questions.length} value={ghostDone} />
        </div>
      ) : null}

      <div className='kmg-question' key={`${current}-${answers.length - (feedback ? 1 : 0)}`} data-feedback={feedback ? (feedback.correct ? 'right' : 'wrong') : 'none'}>
        {question.review ? <span className='kmg-review-tag'>Kordamine</span> : null}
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
            <span className='kmg-mascot' aria-hidden='true'>{companion}</span>
            <p className='kmg-feedback-title'>
              <span className='kmg-feedback-cheer'>{feedback.correct ? PRAISE[answers.length % PRAISE.length] : COMFORT[answers.length % COMFORT.length]}</span>
              {feedback.quick ? <span className='kmg-feedback-quick'>⚡ Välkkiire!</span> : null}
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
          {!feedback.correct && !duel ? <p className='kmg-feedback-note'>See ülesanne tuleb hiljem uuesti.</p> : null}
          <button type='button' className='kmg-next' onClick={proceed}>Edasi</button>
        </div>
      ) : null}
    </section>
  );
}
