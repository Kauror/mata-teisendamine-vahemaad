'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import LogicVisualView, { ProgramText } from '@/app/components/logic/LogicVisualView';
import {
  generateLogicSession,
  LOGIC_CATEGORY,
  LOGIC_QUESTION_COUNT,
  LOGIC_SUBJECT,
  LOGIC_TOPIC,
  logicExerciseId,
  logicRunnerId,
  type LogicPuzzle,
  type LogicPuzzleType,
  type LogicVisual
} from '@/lib/logic/puzzles';
import type { RunnerSessionV3 } from '@/lib/offline/records';
import { useOfflineRunner } from '@/lib/offline/useOfflineRunner';
import { useExerciseActive } from '@/lib/offline/useExerciseActive';
import RunnerPausedScreen from '@/lib/offline/RunnerPausedScreen';
import { StopConfirmPanel } from '@/app/components/StopConfirmPanel';
import type { Learner } from '@/lib/shared/types';

// What is saved for each answered puzzle. `logicVisual` lets the result screens
// draw the puzzle again; the score itself is recomputed by the server from the
// seed (scoreVerifier.verifyLogic), never taken from `isCorrect`.
type ReviewItem = {
  id: string;
  question: string;
  userAnswer: string;
  correctAnswer: number;
  isCorrect: boolean;
  kind: 'choice';
  type: 'logic';
  choiceOptions: string[];
  explanation: string;
  logicVisual: LogicVisual;
};

type LogicRunnerState = {
  score: number;
  selected: string | null;
  reviewItems: ReviewItem[];
  showStopConfirm: boolean;
};

type LogicSession = RunnerSessionV3<LogicPuzzle, ReviewItem, LogicRunnerState, null>;

const KIND_LABELS: Record<LogicPuzzleType, string> = {
  muster: 'Muster',
  arvurida: 'Arvurida',
  sudoku: 'Sudoku',
  'siil-kuhu': 'Siili käsud',
  'siil-tee': 'Siili tee',
  'ei-sobi': 'Mis ei sobi?',
  rida: 'Metsarada',
  vordus: 'Peidetud arvud'
};

const MAIN_CLASS = 'np-page';
const SHELL_CLASS = 'np-shell';

// `preview`: the parent trying a child's puzzles from the parent area. Nothing
// is stored on the phone or sent to the server, no stars, no history, and the
// exercise does not have to be switched on for the child.
export default function LogicRunner({ learner, preview = false }: { learner: Learner; preview?: boolean }) {
  const exerciseId = logicExerciseId(learner);
  const runnerId = logicRunnerId(learner);
  const homeHref = preview ? '/vanem/halda?tab=sisu' : `/${learner}`;
  const backLabel = preview ? '← Vanema ala' : '← Harjutused';
  const router = useRouter();

  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [showStopConfirm, setShowStopConfirm] = useState(false);

  const exerciseActive = useExerciseActive({ learner: preview ? null : learner, exerciseId, subject: LOGIC_SUBJECT, topic: LOGIC_TOPIC, category: LOGIC_CATEGORY });

  const { seed, questions: session, sessionReady, storageError, restart } = useOfflineRunner<LogicPuzzle, ReviewItem, LogicRunnerState>({
    identity: { learner, runnerId, exerciseId, subject: LOGIC_SUBJECT, topic: LOGIC_TOPIC, category: LOGIC_CATEGORY },
    enabled: exerciseActive === true,
    preview,
    // Right after the parent turns Nuputamine on, the phone may still hold
    // the catalogue in which it was hidden; a run stamped with that one
    // would have its stars held. Fetch the current catalogue first.
    waitForCatalogue: 'nuputamine-catalogue',
    newRun: (nextSeed) => ({
      questions: generateLogicSession(learner, nextSeed),
      runnerState: { score: 0, selected: null, reviewItems: [], showStopConfirm: false }
    }),
    restore: (existing: LogicSession) => {
      const state = existing.runnerState;
      setIndex(existing.currentIndex);
      setScore(state.score);
      setSelected(state.selected);
      setReviewItems(state.reviewItems);
      setShowStopConfirm(state.showStopConfirm);
    },
    questionId: (puzzle) => puzzle.id,
    track: (puzzles) => ({
      progress: {
        currentIndex: index,
        currentPhase: index >= puzzles.length && puzzles.length ? 'result' : selected ? 'feedback' : 'question',
        answers: reviewItems,
        runnerState: { score, selected, reviewItems, showStopConfirm }
      },
      saveOn: [index, reviewItems, score, selected, puzzles.length, showStopConfirm],
      timing: index < puzzles.length,
      finished: puzzles.length > 0 && index >= puzzles.length
    }),
    finalPayload: (puzzles) => ({ questionCount: puzzles.length, score, questions: reviewItems }),
    // The shared result screen shows the score, the stars' status and every
    // puzzle again with its solution.
    onFinalized: (outcome, runId) => router.push(`/tulemus?clientId=${encodeURIComponent(runId)}`)
  });

  const current: LogicPuzzle | undefined = session[index];
  const answered = selected !== null;
  const correctOption = current ? current.options[current.correctIndex] : '';
  const isCorrect = Boolean(current && selected === correctOption);

  const choose = (option: string) => {
    if ((!preview && exerciseActive !== true) || !current || answered || storageError) return;
    const correct = option === correctOption;
    setSelected(option);
    if (correct) setScore((value) => value + 1);
    setReviewItems((items) => [...items, {
      id: current.id,
      question: current.prompt,
      userAnswer: option,
      correctAnswer: current.correctIndex,
      isCorrect: correct,
      kind: 'choice',
      type: 'logic',
      choiceOptions: current.options,
      explanation: current.explanation,
      logicVisual: current.visual
    }]);
  };

  const next = () => {
    if (storageError) return;
    setIndex((value) => value + 1);
    setSelected(null);
  };

  if (storageError) {
    return <RunnerPausedScreen variant='practice' mainClassName={MAIN_CLASS} shellClassName='np-shell np-card' message={storageError} backHref={homeHref} />;
  }

  if (!preview && (exerciseActive === null || (exerciseActive && (seed === null || !sessionReady)))) {
    return <main className={MAIN_CLASS}><section className={SHELL_CLASS}><p className='np-loading'>Laadin harjutust...</p></section></main>;
  }

  if (!preview && !exerciseActive) {
    return (
      <main className={MAIN_CLASS}>
        <section className={SHELL_CLASS}>
          <div className='np-top'>
            <Link className='np-back' href={homeHref}>{backLabel}</Link>
          </div>
          <article className='np-card'>
            <h1 className='np-question'>Harjutus ei ole praegu saadaval</h1>
          </article>
        </section>
      </main>
    );
  }

  if (preview && session.length > 0 && index >= session.length) {
    return (
      <main className={MAIN_CLASS}>
        <section className={SHELL_CLASS}>
          <article className='np-card'>
            <p className='np-kind'>Proovimäng · {learner === 'kirsi' ? 'Kirsi' : 'Kiur'}</p>
            <h1 className='np-question'>{score}/{session.length} õiget</h1>
            <p className='np-rule'>Midagi ei salvestatud ja tähti ei antud.</p>
            <button type='button' className='np-next' onClick={() => { restart(); setIndex(0); setScore(0); setSelected(null); setReviewItems([]); }}>Uus rada</button>
            <Link className='np-back np-back-light' href={homeHref}>{backLabel}</Link>
          </article>
        </section>
      </main>
    );
  }

  if (session.length > 0 && index >= session.length) {
    return <main className={MAIN_CLASS}><section className={SHELL_CLASS}><p className='np-loading'>Salvestan tulemust...</p></section></main>;
  }

  if (!current) return <main className={MAIN_CLASS}><section className={SHELL_CLASS}><p className='np-loading'>Laadin harjutust...</p></section></main>;

  return (
    <main className={MAIN_CLASS}>
      <section className={SHELL_CLASS}>
        <div className='np-top'>
          <Link className='np-back' href={homeHref}>{backLabel}</Link>
          <ol className='np-trail' aria-label={`Mõistatus ${index + 1}/${LOGIC_QUESTION_COUNT}`}>
            {session.map((puzzle, step) => {
              const done = reviewItems[step];
              const state = done ? (done.isCorrect ? 'np-step-ok' : 'np-step-miss') : step === index ? 'np-step-now' : '';
              return <li key={puzzle.id} className={`np-step ${state}`} aria-hidden />;
            })}
          </ol>
        </div>
        {preview ? <p className='np-preview-note'>Proovimäng · {learner === 'kirsi' ? 'Kirsi' : 'Kiuri'} ülesanded · ei salvestata</p> : null}
        <article className='np-card'>
          <p className='np-kind'>{KIND_LABELS[current.type]} · {index + 1}/{LOGIC_QUESTION_COUNT}</p>
          <h1 className='np-question'>{current.prompt}</h1>
          <p className='np-rule'>{current.rule}</p>
          <LogicVisualView visual={current.visual} revealed={answered} answer={correctOption} />
          <div className={`np-options np-options-${current.optionKind} np-options-${current.options.length}`}>
            {current.options.map((option) => {
              const isAnswer = answered && option === correctOption;
              const isWrong = answered && selected === option && option !== correctOption;
              return (
                <button
                  key={option}
                  type='button'
                  className={`np-option${isAnswer ? ' correct' : ''}${isWrong ? ' wrong' : ''}`}
                  disabled={answered}
                  onClick={() => choose(option)}
                >
                  {current.optionKind === 'program' ? <ProgramText text={option} /> : option}
                </button>
              );
            })}
          </div>
          {answered ? (
            <div className={`np-feedback ${isCorrect ? 'correct' : 'wrong'}`} role='status'>
              <strong>{isCorrect ? 'Õige!' : `Õige vastus on ${correctOption}.`}</strong>
              <span>{current.explanation}</span>
            </div>
          ) : null}
          {answered ? <button type='button' className='np-next' onClick={next}>{index + 1 === session.length ? 'Vaata tulemust' : 'Järgmine'}</button> : null}
        </article>
        <footer className='np-footer'>
          {showStopConfirm ? (
            <StopConfirmPanel titleId='np-stop-title' question='Kas soovid harjutuse lõpetada?' continueLabel='Jätka harjutust' confirmLabel='Jah, lõpeta' href={homeHref} onContinue={() => setShowStopConfirm(false)} />
          ) : (
            <button type='button' className='stop-button' onClick={() => setShowStopConfirm(true)}>Lõpeta harjutus</button>
          )}
        </footer>
      </section>
    </main>
  );
}
