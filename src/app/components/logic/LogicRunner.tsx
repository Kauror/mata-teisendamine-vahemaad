'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import LogicVisualView from '@/app/components/logic/LogicVisualView';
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
import {
  createRunnerSession,
  ensureRunIdInCurrentUrl,
  finalizeRunnerSession,
  getCatalogueContract,
  getLocalAttempt,
  isExercisePermittedOffline,
  loadRunnerSession,
  RunnerNeedsNetworkError,
  runnerStorageFailure,
  syncNow
} from '@/lib/offline/api';
import type { CatalogueContract } from '@/lib/offline/api';
import type { RunnerSessionV3 } from '@/lib/offline/records';
import { getOfflineRunnerCapability } from '@/lib/offline/capabilities';
import { useRunnerAutosave, useRunnerCheckpoint, useVisibleElapsedTimer } from '@/lib/offline/useRunnerLifecycle';
import { useExerciseActive } from '@/lib/offline/useExerciseActive';
import { contractFromSession, runnerFinalizeContract } from '@/lib/offline/runnerContract';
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
  'siil-kuhu': 'Siili teekond',
  'siil-tee': 'Siili teekond',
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

  const [runId, setRunId] = useState<string | null>(null);
  const [seed, setSeed] = useState<number | null>(null);
  const [session, setSession] = useState<LogicPuzzle[]>([]);
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [saved, setSaved] = useState(false);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const startedAtRef = useRef(new Date().toISOString());
  const contractRef = useRef<CatalogueContract | null>(null);
  const current: LogicPuzzle | undefined = session[index];
  const answered = selected !== null;
  const correctOption = current ? current.options[current.correctIndex] : '';
  const isCorrect = Boolean(current && selected === correctOption);

  const exerciseActive = useExerciseActive({ learner: preview ? null : learner, exerciseId, subject: LOGIC_SUBJECT, topic: LOGIC_TOPIC, category: LOGIC_CATEGORY });

  // The parent's trial round lives only in this page's memory.
  useEffect(() => {
    if (!preview || sessionReady) return;
    const nextSeed = Date.now();
    setSeed(nextSeed);
    setSession(generateLogicSession(learner, nextSeed));
    setSessionReady(true);
  }, [learner, preview, sessionReady]);

  useEffect(() => {
    if (preview || exerciseActive !== true || sessionReady) return;
    let cancelled = false;
    void (async () => {
      const id = ensureRunIdInCurrentUrl();
      setRunId(id);
      const existing = await loadRunnerSession<LogicPuzzle, ReviewItem, LogicRunnerState, null>(id);
      if (cancelled) return;
      if (existing) {
        if (existing.runnerId !== runnerId) throw new Error('See salvestatud jooks kuulub teisele harjutusele.');
        const state = existing.runnerState;
        startedAtRef.current = existing.startedAt;
        contractRef.current = contractFromSession(existing);
        setSeed(Number(existing.seed));
        setSession(existing.questions);
        setIndex(existing.currentIndex);
        setScore(state.score);
        setSelected(state.selected);
        setReviewItems(state.reviewItems);
        setShowStopConfirm(state.showStopConfirm);
        setElapsedSeconds(Math.floor(existing.activeElapsedMs / 1000));
        setSessionReady(true);
        return;
      }
      if (await getLocalAttempt(id)) {
        window.location.replace(`/tulemus?clientId=${encodeURIComponent(id)}`);
        return;
      }
      // Right after the parent turns Nuputamine on, the phone may still hold
      // the catalogue in which it was hidden; a run stamped with that one
      // would have its stars held. Fetch the current catalogue first.
      const match = { exerciseId, subject: LOGIC_SUBJECT, topic: LOGIC_TOPIC, category: LOGIC_CATEGORY };
      // A sync already running (the app's own start-up pull) makes syncNow return
      // early, so keep asking for a while; give up after about 15 s (offline).
      for (let attempt = 0; attempt < 20 && !await isExercisePermittedOffline(learner, match); attempt += 1) {
        if (attempt > 0) await new Promise((resolve) => window.setTimeout(resolve, 750));
        await syncNow('nuputamine-catalogue').catch(() => undefined);
        if (cancelled) return;
      }
      if (cancelled) return;
      const nextSeed = Date.now();
      const questions = generateLogicSession(learner, nextSeed);
      const contract = await getCatalogueContract(learner);
      const capability = getOfflineRunnerCapability(runnerId);
      if (!contract || !capability) throw new RunnerNeedsNetworkError('Ühenda seade internetiga, et harjutus ette valmistada.');
      const startedAt = new Date().toISOString();
      // Returns the stored session when an overlapping start already wrote one
      // for this run id; the screen must show that session, not this one.
      const created = await createRunnerSession<LogicPuzzle, ReviewItem, LogicRunnerState, null>({
        runId: id,
        learner,
        runnerId,
        exerciseId,
        subject: LOGIC_SUBJECT,
        topic: LOGIC_TOPIC,
        category: LOGIC_CATEGORY,
        seed: nextSeed,
        questions,
        answers: [],
        currentIndex: 0,
        currentPhase: 'question',
        runnerState: { score: 0, selected: null, reviewItems: [], showStopConfirm: false },
        catalogueVersion: contract.catalogueVersion,
        rewardPolicyVersion: contract.rewardPolicyVersion,
        generatorVersion: capability.generatorVersion,
        runnerVersion: capability.runnerVersion,
        rotationVersion: capability.rotationVersion,
        startedAt
      });
      if (cancelled) return;
      startedAtRef.current = created.startedAt;
      contractRef.current = contract;
      setSeed(Number(created.seed ?? nextSeed));
      setSession(created.questions);
      setSessionReady(true);
    })().catch((error) => {
      if (!cancelled) setStorageError(runnerStorageFailure(error).message);
    });
    return () => { cancelled = true; };
  }, [exerciseActive, exerciseId, learner, preview, runnerId, sessionReady]);

  const snapshotRef = useRunnerAutosave<LogicSession>({
    currentIndex: index,
    currentPhase: index >= session.length && session.length ? 'result' : selected ? 'feedback' : 'question',
    answers: reviewItems,
    activeElapsedMs: elapsedSeconds * 1000,
    runnerState: { score, selected, reviewItems, showStopConfirm },
    status: storageError ? 'paused' : 'active'
  }, {
    enabled: !preview && sessionReady && !saved && !storageError && !(session.length > 0 && index >= session.length),
    runId,
    setStorageError,
    changes: [index, reviewItems, runId, saved, score, selected, session.length, sessionReady, showStopConfirm, storageError]
  });

  useVisibleElapsedTimer(sessionReady && !saved && !storageError && index < session.length, setElapsedSeconds);
  useRunnerCheckpoint<LogicSession>({ enabled: !preview && sessionReady && !saved, runId, snapshotRef, setStorageError });

  useEffect(() => {
    if (preview || !sessionReady || !runId || index < session.length || saved || exerciseActive !== true || !session.length) return;
    setSaved(true);

    void (async () => {
      await finalizeRunnerSession({
        ...runnerFinalizeContract(runnerId, contractRef.current),
        runId,
        seed: seed ?? 0,
        questionIds: session.map((puzzle) => puzzle.id),
        learner,
        subject: LOGIC_SUBJECT,
        topic: LOGIC_TOPIC,
        category: LOGIC_CATEGORY,
        exerciseId,
        startedAt: startedAtRef.current,
        questionCount: session.length,
        score,
        elapsedSeconds: Math.max(1, elapsedSeconds),
        questions: reviewItems
      });
      // The shared result screen shows the score, the stars' status and every
      // puzzle again with its solution. A client-side move, like the other
      // runners: a full page load would cut off the upload just started.
      router.push(`/tulemus?clientId=${encodeURIComponent(runId)}`);
    })().catch((error) => {
      setSaved(false);
      setStorageError(runnerStorageFailure(error).message);
    });
  }, [elapsedSeconds, exerciseActive, exerciseId, index, learner, preview, reviewItems, router, runId, runnerId, saved, score, seed, session, sessionReady]);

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
            <button type='button' className='np-next' onClick={() => { setSessionReady(false); setIndex(0); setScore(0); setSelected(null); setReviewItems([]); }}>Uus rada</button>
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
                  {option}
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
