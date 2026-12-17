'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import EnglishMatchingBoard, { type EnglishMatchingBoardState } from '@/app/components/EnglishMatchingBoard';
import Celebration from '@/app/components/Celebration';
import { StopConfirmPanel } from '@/app/components/StopConfirmPanel';
import { ENGLISH_PACKS, pickSprintBoardWords, shuffle } from '@/lib/englishGame';
import { fetchBestEnglishSprintScore } from '@/lib/englishHistory';
import type { EnglishVocabularyWord } from '@/lib/englishVocabulary';
import { useExerciseActive } from '@/lib/offline/useExerciseActive';
import { useOfflineRunner } from '@/lib/offline/useOfflineRunner';
import RunnerPausedScreen from '@/lib/offline/RunnerPausedScreen';

type FailedSprintPair = {
  word: EnglishVocabularyWord;
  chosenOption: EnglishVocabularyWord;
};

type SprintReward = {
  awardedAmount: number;
  balanceAfter: number;
  capReached: boolean;
} | null;

type SprintReviewItem = {
  id: string;
  taskId: string;
  question: string;
  userAnswer: string;
  correctAnswer: number;
  correctAnswerText: string;
  isCorrect: boolean;
  kind: 'choice';
  choiceOptions: string[];
  explanation?: string;
  vocabularyId: string;
};

type EnglishSprintRunnerState = {
  score: number;
  streak: number;
  boardSeed: number;
  ended: boolean;
  timeLeft: number;
  failedPair: FailedSprintPair | null;
  pairs: number;
  mistakes: number;
  boardState: EnglishMatchingBoardState;
  reviewItems: SprintReviewItem[];
};

const INITIAL_BOARD_STATE: EnglishMatchingBoardState = { boardKey: '', selectedEnglishId: null, selectedEstonianId: null, completedIds: [], feedback: '' };

export default function SprintPage() {
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [beatRecord, setBeatRecord] = useState(false);
  const [streak, setStreak] = useState(0);
  const [boardSeed, setBoardSeed] = useState(1);
  const [ended, setEnded] = useState(false);
  const [timeLeft, setTimeLeft] = useState(12);
  const [failedPair, setFailedPair] = useState<FailedSprintPair | null>(null);
  const [reward, setReward] = useState<SprintReward>(null);
  const [pairs, setPairs] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [boardState, setBoardState] = useState<EnglishMatchingBoardState>(INITIAL_BOARD_STATE);
  const [reviewItems, setReviewItems] = useState<SprintReviewItem[]>([]);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  // The clock waits for "Alusta": the board is hidden until then, so the
  // child is not losing seconds while the page draws.
  const [started, setStarted] = useState(false);
  const endedRef = useRef(false);
  const failedPairRef = useRef<FailedSprintPair | null>(null);
  const scoreRef = useRef(0);
  const pairsRef = useRef(0);
  const mistakesRef = useRef(0);

  const sprintActive = useExerciseActive({ learner: 'kiur', exerciseId: 'kiur.english.sprint', subject: 'inglise-keel', topic: 'sprint', category: 'Inglise keel - sprint' });

  const runner = useOfflineRunner<EnglishVocabularyWord, SprintReviewItem, EnglishSprintRunnerState>({
    identity: { learner: 'kiur', runnerId: 'kiur-english-sprint', exerciseId: 'kiur.english.sprint', subject: 'inglise-keel', topic: 'sprint', category: 'Inglise keel - sprint' },
    enabled: sprintActive === true,
    networkMessage: 'Ühenda seade internetiga, et sprint enne võrguühenduseta kasutamist ette valmistada.',
    newRun: () => ({
      questions: ENGLISH_PACKS.flatMap((pack) => pack.words).map((word) => ({ ...word })),
      runnerState: { score: 0, streak: 0, boardSeed: 1, ended: false, timeLeft: 12, failedPair: null, pairs: 0, mistakes: 0, boardState: INITIAL_BOARD_STATE, reviewItems: [] },
      currentPhase: 'matching'
    }),
    restore: (existing) => {
      const state = existing.runnerState;
      endedRef.current = state.ended;
      failedPairRef.current = state.failedPair;
      scoreRef.current = state.score;
      pairsRef.current = state.pairs;
      mistakesRef.current = state.mistakes;
      setScore(state.score);
      setStreak(state.streak);
      setBoardSeed(state.boardSeed);
      setEnded(state.ended);
      setTimeLeft(state.timeLeft);
      setFailedPair(state.failedPair);
      setPairs(state.pairs);
      setMistakes(state.mistakes);
      setBoardState(state.boardState);
      setReviewItems(state.reviewItems ?? existing.answers ?? []);
      // A sprint already under way (resumed after a reload) keeps going.
      if (state.pairs > 0 || state.mistakes > 0 || state.timeLeft < 12) setStarted(true);
    },
    onCreated: () => setBoardState(INITIAL_BOARD_STATE),
    questionId: (word) => word.id,
    track: () => ({
      progress: {
        currentIndex: boardSeed,
        currentPhase: ended ? 'result' : 'matching',
        answers: reviewItems,
        runnerState: { score, streak, boardSeed, ended, timeLeft, failedPair, pairs, mistakes, boardState, reviewItems }
      },
      saveOn: [boardSeed, boardState, ended, failedPair, mistakes, pairs, reviewItems, score, streak, timeLeft],
      // The sprint keeps its own clock (below): it also counts time left.
      timing: false,
      finished: ended
    }),
    checkpointWhen: !ended,
    minimumSeconds: 0,
    finalPayload: () => {
      const finalScore = scoreRef.current;
      const finalQuestionCount = pairsRef.current + mistakesRef.current;

      // Compare before setBest overwrites it — the result screen renders after
      // this, by which point `best` already equals the new score.
      if (finalScore > best && finalScore > 0) {
        setBest(finalScore);
        setBeatRecord(true);
      }

      // A timed-out run with no interaction is not an attempt. Persisting a fake
      // questionCount would create an unrecoverable v2 validation failure.
      if (reviewItems.length === 0 || finalQuestionCount !== reviewItems.length) {
        window.location.replace('/kiur/inglise-keel');
        return null;
      }

      // Local-first: the run is saved on the device, then synced best-effort.
      // The result shows immediately whether online or off.
      return {
        difficulty: 'Tavaline',
        questionIds: reviewItems.map((item) => item.taskId),
        questionCount: finalQuestionCount,
        score: finalScore,
        questions: reviewItems
      };
    },
    onFinalized: (outcome) => setReward((outcome.reward as SprintReward) ?? null)
  });
  const { runId, sessionReady, storageError, elapsedSeconds, setElapsedSeconds } = runner;
  const wordPool = runner.questions;
  const runSeed = runner.seed ?? 0;

  const boardShuffleSeed = runSeed + boardSeed * 10_007;
  const boardLayoutSeed = runSeed + boardSeed * 20_011;
  const boardWords = useMemo(() => pickSprintBoardWords(shuffle(wordPool, boardShuffleSeed), 5), [wordPool, boardShuffleSeed]);

  useEffect(() => {
    void fetchBestEnglishSprintScore()
      .then(setBest)
      .catch(() => setBest(0));
  }, []);

  useEffect(() => {
    if (!started || ended || sprintActive !== true || !sessionReady || storageError) return;
    const t = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setElapsedSeconds((value) => value + 1);
      setTimeLeft((v) => {
        if (v <= 1) {
          endedRef.current = true;
          setEnded(true);
          return 0;
        }
        return v - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [ended, sessionReady, setElapsedSeconds, sprintActive, started, storageError]);

  if (storageError) {
    return <RunnerPausedScreen variant='practice' mainClassName='container english-page' shellClassName='practice-shell english-shell' title='Sprint on peatatud' message={storageError} backHref='/kiur' />;
  }

  if (sprintActive === null || !sessionReady) {
    return <main className='container english-page'><section className='practice-shell english-shell'>Laadin sprinti...</section></main>;
  }

  if (!sprintActive) {
    return (
      <main className='container english-page'>
        <section className='practice-shell english-shell'>
          <Link className='practice-back-button' href='/kiur'>&larr; Harjutused</Link>
          <header className='subject-header'>
            <div className='subject-emoji'>ABC</div>
            <h1>Sprint ei ole praegu saadaval</h1>
          </header>
        </section>
      </main>
    );
  }

  if (ended) {
    return <main className='english-page sprint-result-page'>
      {beatRecord ? <Celebration /> : null}
      <section className='sprint-result-panel'>
        <header className='sprint-result-header'>
          <div className='sprint-result-emoji' aria-hidden>🔤</div>
          <h1 className='sprint-result-title'>Sprint lõppes</h1>
          {beatRecord ? <p className='sprint-record-badge' role='status'><span aria-hidden>🏆</span> Uus rekord!</p> : null}
          <p className='sprint-result-subtitle'>Siin on selle sprindi kokkuvõte.</p>
        </header>
        <div className='sprint-result-stats-grid'>
          <article className='sprint-result-stat-card'>
            <p className='sprint-result-stat-label'>Parim sprint</p>
            <p className='sprint-result-stat-value'>{Math.max(best, score)}</p>
          </article>
          <article className='sprint-result-stat-card'>
            <p className='sprint-result-stat-label'>Hetke skoor</p>
            <p className='sprint-result-stat-value'>{score}</p>
          </article>
          <article className='sprint-result-stat-card'>
            <p className='sprint-result-stat-label'>Kulunud aeg</p>
            <p className='sprint-result-stat-value'>{elapsedSeconds}s</p>
          </article>
        </div>
        {failedPair && (
          <section className='sprint-failed-card'>
            <h2>Viimane sõna</h2>
            <p><strong>{failedPair.word.english}</strong> tähendab <strong>{failedPair.word.estonian}</strong>.</p>
            <p>Sina valisid: <strong>{failedPair.chosenOption.estonian}</strong>.</p>
          </section>
        )}
        {reward && (reward.awardedAmount > 0 || reward.capReached) && (
          <section className='sprint-failed-card sprint-reward-card'>
            <h2>Tähed</h2>
            <p>Teenitud: <strong>+{reward.awardedAmount.toLocaleString('et-EE', { maximumFractionDigits: 1 })} ⭐</strong></p>
            <p>Tähed kokku: <strong>{reward.balanceAfter.toLocaleString('et-EE', { maximumFractionDigits: 1 })} ⭐</strong></p>
            {reward.capReached && reward.awardedAmount === 0 && <p>Tänane õppimise punktipiir on täis.</p>}
          </section>
        )}
        <div className='sprint-result-actions'>
          <button className='sprint-primary-button' onClick={() => window.location.assign('/kiur/inglise-keel/sprint')}>▶ Proovi uuesti</button>
          <Link className='sprint-secondary-button' href='/kiur'>← Harjutused</Link>
        </div>
      </section>
    </main>;
  }

  return <main className='container english-page'><section className='practice-shell english-shell'>
    {/* Leaving drops the sprint, so it asks first (audit 4.12 #18). */}
    <button type='button' className='practice-back-button' onClick={() => setShowStopConfirm(true)}>← Katkesta sprint</button>
    <div className='matching-hud'><strong>Sprint</strong><span>Skoor: {score}</span><span>Jada: {streak}</span><span>Aeg: {timeLeft}s</span><span>Parim: {best}</span></div>
    {!started ? (
      <div className='sprint-start'>
        <p>Ühenda inglise sõna ja selle tähendus. Iga õige paar annab aega juurde. Kell hakkab käima, kui vajutad „Alusta“.</p>
        <button type='button' className='sprint-primary-button' onClick={() => setStarted(true)}>▶ Alusta</button>
      </div>
    ) : <EnglishMatchingBoard words={boardWords} layoutSeed={boardLayoutSeed} state={boardState} onStateChange={setBoardState} onPair={(ok, word, chosenOption) => {
      if (endedRef.current || storageError) return;
      const item: SprintReviewItem = {
        id: `${runId ?? 'run'}:${boardSeed}:${reviewItems.length}:${word.id}`,
        taskId: `${runId ?? 'run'}:${boardSeed}:${reviewItems.length}:${word.id}`,
        question: word.english,
        userAnswer: chosenOption.estonian,
        correctAnswer: 0,
        correctAnswerText: word.estonian,
        isCorrect: ok,
        kind: 'choice',
        choiceOptions: [word.estonian],
        explanation: ok ? undefined : `Valisid: ${chosenOption.estonian}. Õige vastus: ${word.estonian}.`,
        vocabularyId: word.id
      };
      setReviewItems((items) => [...items, item]);
      if (ok) {
        pairsRef.current += 1;
        setPairs(pairsRef.current);
        scoreRef.current += 1;
        setScore(scoreRef.current);
        setStreak((v) => v + 1);
      } else {
        const failed = { word, chosenOption };
        failedPairRef.current = failed;
        setFailedPair(failed);
        endedRef.current = true;
        mistakesRef.current += 1;
        setMistakes(mistakesRef.current);
        setEnded(true);
      }
    }} onBoardComplete={() => {
      if (endedRef.current) return;
      setTimeLeft((v) => Math.min(16, 12 + Math.min(v, 4)));
      setBoardSeed((v) => v + 1);
    }} showFeedback={false} />}
    {showStopConfirm ? (
      <footer className='test-actions-panel'>
        <StopConfirmPanel titleId='sprint-stop-title' question='Kas katkestad sprindi? Selle sprindi tulemust ei salvestata.' continueLabel='Jätka sprinti' confirmLabel='Jah, katkesta' href='/kiur' onContinue={() => setShowStopConfirm(false)} reveal />
      </footer>
    ) : null}
  </section></main>;
}
