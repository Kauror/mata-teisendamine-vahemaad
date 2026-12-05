'use client';

import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { KM_HEARTS, gradeRound } from '@/lib/korrutusmang/rules';
import type { KmAnswer, KmDuelView, KmQuestion, KmRoundResult } from '@/lib/korrutusmang/types';
import KmVisualView from './KmVisualView';

type Feedback = { correct: boolean; given: string; quick: boolean } | null;

const PRAISE = ['Tubli!', 'Väga hea!', 'Super!', 'Õige!', 'Hästi tehtud!'];
const COMFORT = ['Pole hullu!', 'Juhtub ka parimatega!', 'Järgmine kord läheb paremini!'];

// The longest typed answer: world 6 reaches 250 × 1000 = 250000.
const KM_MAX_DIGITS = 7;

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'] as const;

// The question is the hero of the screen (Kaur 5.12: "the exercise has to be
// bigger than the answer"): a bare equation is drawn large, a word problem at
// reading size. Answers sit lower, in the thumb zone, and are visibly smaller.
function promptSize(prompt: string): 'equation' | 'short' | 'story' {
  if (prompt.length <= 24 && /^[\d\s×:+\-−=?.,()]+$/u.test(prompt)) return 'equation';
  return prompt.length <= 40 ? 'short' : 'story';
}

// Short answers side by side (one glance, one thumb), longer ones stacked.
function optionColumns(options: string[]): number {
  const longest = Math.max(...options.map((option) => option.length));
  if (longest <= 4) return Math.min(options.length, 4);
  if (longest <= 10 && options.length <= 2) return 2;
  return 1;
}

export type KmPlayMode =
  | { kind: 'level' }
  // A duel: every question once, no hearts. `ghost` is the sibling's run to race.
  | { kind: 'duel'; rivalName: string; rivalCompanion: string; ghost: KmDuelView['ghost'] | null };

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
  const [confirmQuit, setConfirmQuit] = useState(false);
  // A duel opens with a short "you vs. sibling" splash; the clock starts after it.
  const [versus, setVersus] = useState(mode.kind === 'duel');
  const nextRef = useRef<HTMLButtonElement>(null);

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

  useEffect(() => {
    if (!versus) return undefined;
    const timer = window.setTimeout(() => {
      shownAt.current = Date.now();
      setVersus(false);
    }, 1900);
    return () => window.clearTimeout(timer);
  }, [versus]);

  // Keyboard and switch users land on "Edasi" as soon as the verdict shows.
  useEffect(() => {
    if (feedback) nextRef.current?.focus();
  }, [feedback]);

  const quit = () => (answers.length ? setConfirmQuit(true) : onQuit());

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
    else setTyped((value) => (value.length < KM_MAX_DIGITS ? `${value}${key}` : value));
  };

  const ghostDone = duel?.ghost ? duel.ghost.filter((item) => item.at * 1000 <= clock).length : 0;

  const size = promptSize(question.prompt);
  // A typed answer is written straight into the equation, where the ? was.
  const slotted = question.input === 'number' && question.prompt.includes('?');
  const verdict = feedback ? (feedback.correct ? 'right' : 'wrong') : 'idle';
  const parts = slotted ? question.prompt.split('?') : [question.prompt];
  // A long equation (250 × 1000 = 250000) shrinks to fit the phone: CSS sizes
  // the font by its length, counting what is typed so far, never the answer.
  const equationChars = question.prompt.length - 1 + (slotted ? Math.max(2, typed.length) : 1);
  const promptStyle = size === 'equation' ? ({ '--kmg-eq-chars': equationChars } as CSSProperties) : undefined;

  return (
    <section className='kmg-play' aria-label={title} data-feedback={Boolean(feedback)}>
      <header className='kmg-play-top'>
        <button type='button' className='kmg-quit' onClick={quit} aria-label='Lõpeta voor'>✕</button>
        <progress className='kmg-progress' max={questions.length} value={solved} aria-label={`Lahendatud ${solved} ülesannet ${questions.length}-st`} />
        <span className='kmg-count' aria-hidden='true'>{solved}/{questions.length}</span>
        {duel ? (
          <span className='kmg-duel-tag'>⚔️</span>
        ) : (
          <span className='kmg-hearts' aria-label={`Südameid alles: ${hearts}`}>
            {Array.from({ length: KM_HEARTS }, (_, index) => <span key={index} data-on={index < hearts}>{index < hearts ? '❤️' : '🤍'}</span>)}
          </span>
        )}
      </header>

      {duel?.ghost ? (
        <div className='kmg-ghost' aria-label={`${duel.rivalName} oli samal ajal ${ghostDone}. ülesande juures`}>
          <span className='kmg-ghost-name'>👻 {duel.rivalName}</span>
          <progress className='kmg-ghost-bar' max={questions.length} value={ghostDone} />
        </div>
      ) : null}

      <div className='kmg-stage'>
        <div className='kmg-question' key={`${current}-${answers.length - (feedback ? 1 : 0)}`} data-feedback={feedback ? verdict : 'none'}>
          {feedback?.correct ? (
            <span className='kmg-sparkles' aria-hidden='true'>
              {Array.from({ length: 8 }, (_, index) => <span key={index}>{index % 2 ? '⭐' : '✨'}</span>)}
            </span>
          ) : null}
          {question.review ? <span className='kmg-review-tag'>Kordamine</span> : null}
          {question.visual ? <KmVisualView visual={question.visual} /> : null}
          <p className='kmg-prompt' data-size={size} style={promptStyle} aria-live='polite'>
            {parts.map((part, index) => (
              <Fragment key={index}>
                {part}
                {index < parts.length - 1 ? <span className='kmg-slot' data-state={verdict} data-empty={!typed}>{typed || '?'}</span> : null}
              </Fragment>
            ))}
          </p>
        </div>
      </div>

      <div className='kmg-answers'>
        {question.input === 'choice' ? (
          <div className='kmg-options' data-columns={optionColumns(question.options)}>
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
            {slotted ? null : <output className='kmg-typed' data-state={verdict} aria-live='polite'>{typed || ' '}</output>}
            <div className='kmg-keypad'>
              {KEYPAD.map((key) => (
                <button key={key} type='button' className='kmg-key' data-key={key === 'OK' ? 'ok' : key === '⌫' ? 'back' : 'digit'} disabled={Boolean(feedback) || (key === 'OK' && !typed)} onClick={() => press(key)} aria-label={key === '⌫' ? 'Kustuta' : key === 'OK' ? 'Kontrolli' : key}>
                  {key}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {feedback ? (
        <div className='kmg-feedback' data-correct={feedback.correct} role='status'>
          <div className='kmg-mascot-row'>
            <span className='kmg-mascot' aria-hidden='true'>{companion}</span>
            <p className='kmg-feedback-title'>
              <span className='kmg-feedback-cheer'>{feedback.correct ? `✓ ${PRAISE[answers.length % PRAISE.length]}` : COMFORT[answers.length % COMFORT.length]}</span>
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
          <button ref={nextRef} type='button' className='kmg-next' onClick={proceed}>Edasi</button>
        </div>
      ) : null}

      {feedback?.quick ? <span className='kmg-zap-flash' aria-hidden='true' /> : null}

      {versus && duel ? (
        <div className='kmg-versus-splash' aria-hidden='true'>
          <span className='kmg-vs-side kmg-vs-me'><span className='kmg-vs-emoji'>{companion}</span>Sina</span>
          <span className='kmg-vs-mark'>VS</span>
          <span className='kmg-vs-side kmg-vs-rival'><span className='kmg-vs-emoji'>{duel.rivalCompanion}</span>{duel.rivalName}</span>
        </div>
      ) : null}

      {confirmQuit ? (
        <div className='kmg-sheet-backdrop' role='presentation' onClick={() => setConfirmQuit(false)}>
          <section className='kmg-sheet' role='alertdialog' aria-modal='true' aria-labelledby='kmg-quit-title' onClick={(event) => event.stopPropagation()}>
            <p className='kmg-sheet-emoji' aria-hidden='true'>{companion}</p>
            <h2 id='kmg-quit-title' className='kmg-sheet-title'>Kas lõpetad?</h2>
            <p className='kmg-sheet-goal'>Kui praegu lõpetad, jääb selle vooru tulemus salvestamata.</p>
            <div className='kmg-result-actions'>
              <button type='button' className='kmg-primary' onClick={() => setConfirmQuit(false)}>Mängin edasi</button>
              <button type='button' className='kmg-secondary' onClick={onQuit}>Lõpetan</button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}
