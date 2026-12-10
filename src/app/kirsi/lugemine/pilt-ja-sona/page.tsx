'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import PictureWordSprintBoard, { type PictureWordSprintBoardState } from '@/app/components/PictureWordSprintBoard';
import Celebration from '@/app/components/Celebration';
import { StopConfirmPanel } from '@/app/components/StopConfirmPanel';
import { fetchBestKirsiReadingSprintScore } from '@/lib/kirsiReadingHistory';
import { buildKirsiPictureWordBoard, buildKirsiPictureWordQuestion, KIRSI_READING_PAIRS, KirsiReadingPair } from '@/lib/kirsiReadingPairs';
import { formatStars } from '@/lib/formatStars';
import { formatElapsed } from '@/lib/validation';
import { useExerciseActive } from '@/lib/offline/useExerciseActive';
import { useOfflineRunner } from '@/lib/offline/useOfflineRunner';
import RunnerPausedScreen from '@/lib/offline/RunnerPausedScreen';

type ReviewItem = {
  taskId: string;
  id: string;
  question: string;
  userAnswer: string;
  correctAnswer: number;
  isCorrect: boolean;
  kind: 'choice';
  image: string;
  selectedWord: string;
  correctWord: string;
  vocabularyId: string;
};

type WrongMatch = {
  picture: KirsiReadingPair;
  selected: KirsiReadingPair;
};

type SprintReward = {
  awardedAmount: number;
  balanceAfter: number;
  capReached: boolean;
} | null;

type PictureWordRunnerState = {
  started: boolean;
  score: number;
  streak: number;
  boardIndex: number;
  ended: boolean;
  wrongMatch: WrongMatch | null;
  reviewItems: ReviewItem[];
  showStopConfirm: boolean;
  boardState: PictureWordSprintBoardState;
};

const INITIAL_BOARD_STATE: PictureWordSprintBoardState = { boardKey: '', selectedPictureId: null, selectedWordId: null, completedIds: [] };

const BOARD_SIZE = 5;

// Never two look-alike pictures (🍳 and 🥚) on one board.
function buildBoardPairs(pool: KirsiReadingPair[], runSeed: number, boardIndex: number) {
  return buildKirsiPictureWordBoard(pool, runSeed, boardIndex, BOARD_SIZE);
}

export default function KirsiPictureWordSprintPage() {
  const [started, setStarted] = useState(false);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [beatRecord, setBeatRecord] = useState(false);
  const [streak, setStreak] = useState(0);
  const [boardIndex, setBoardIndex] = useState(0);
  const [ended, setEnded] = useState(false);
  const [wrongMatch, setWrongMatch] = useState<WrongMatch | null>(null);
  const [reward, setReward] = useState<SprintReward>(null);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [boardState, setBoardState] = useState<PictureWordSprintBoardState>(INITIAL_BOARD_STATE);
  const endedRef = useRef(false);

  const exerciseActive = useExerciseActive({ learner: 'kirsi', exerciseId: 'kirsi.reading.pilt-ja-sona', subject: 'lugemine', topic: 'pilt-ja-sona', category: 'Lugemine - pilt ja sõna' });

  const runner = useOfflineRunner<KirsiReadingPair, ReviewItem, PictureWordRunnerState>({
    identity: { learner: 'kirsi', runnerId: 'kirsi-picture-word', exerciseId: 'kirsi.reading.pilt-ja-sona', subject: 'lugemine', topic: 'pilt-ja-sona', category: 'Lugemine - pilt ja sõna' },
    enabled: exerciseActive === true,
    autoStart: false,
    newRun: () => ({
      questions: [...KIRSI_READING_PAIRS],
      runnerState: { started: true, score: 0, streak: 0, boardIndex: 0, ended: false, wrongMatch: null, reviewItems: [], showStopConfirm: false, boardState: INITIAL_BOARD_STATE },
      currentPhase: 'matching'
    }),
    restore: (existing) => {
      const state = existing.runnerState;
      endedRef.current = state.ended;
      setStarted(state.started);
      setScore(state.score);
      setStreak(state.streak);
      setBoardIndex(state.boardIndex);
      setEnded(state.ended);
      setWrongMatch(state.wrongMatch);
      setReviewItems(state.reviewItems);
      setShowStopConfirm(state.showStopConfirm);
      setBoardState(state.boardState);
    },
    onCreated: () => {
      endedRef.current = false;
      setStarted(true);
      setEnded(false);
      setScore(0);
      setStreak(0);
      setBoardIndex(0);
      setWrongMatch(null);
      setReward(null);
      setReviewItems([]);
      setShowStopConfirm(false);
      setBoardState(INITIAL_BOARD_STATE);
    },
    questionId: (pair) => pair.id,
    track: () => ({
      progress: {
        currentIndex: boardIndex,
        currentPhase: ended ? 'result' : started ? 'matching' : 'start',
        answers: reviewItems,
        runnerState: { started, score, streak, boardIndex, ended, wrongMatch, reviewItems, showStopConfirm, boardState }
      },
      saveOn: [boardIndex, boardState, ended, reviewItems, score, showStopConfirm, started, streak, wrongMatch],
      timing: started && !ended,
      finished: ended
    }),
    autosaveWhen: started,
    checkpointWhen: started && !ended,
    minimumSeconds: 0,
    finalPayload: () => {
      // Compare before setBest overwrites it — the result screen renders after
      // this, by which point `best` already equals the new score.
      if (score > best && score > 0) {
        setBest(score);
        setBeatRecord(true);
      }
      return {
        difficulty: 'Sprint',
        questionIds: reviewItems.map((item) => item.taskId),
        questionCount: score + 1,
        score,
        questions: reviewItems
      };
    },
    onFinalized: (outcome) => setReward((outcome.reward as SprintReward) ?? null)
  });
  const { runId, sessionReady, idle, storageError, elapsedSeconds } = runner;
  const pairPool = runner.questions.length ? runner.questions : KIRSI_READING_PAIRS;
  const runSeed = runner.seed ?? 0;

  const boardPairs = useMemo(() => buildBoardPairs(pairPool, runSeed, boardIndex), [boardIndex, pairPool, runSeed]);

  useEffect(() => {
    void fetchBestKirsiReadingSprintScore()
      .then(setBest)
      .catch(() => setBest(0));
  }, []);

  const startGame = () => {
    if (exerciseActive !== true || storageError) return;
    if (ended) {
      window.location.assign('/kirsi/lugemine/pilt-ja-sona');
      return;
    }
    runner.start();
  };

  const recordPair = (ok: boolean, picture: KirsiReadingPair, selected: KirsiReadingPair) => {
    if (endedRef.current || storageError) return;

    const item: ReviewItem = {
        taskId: `${runId ?? 'run'}:${boardIndex}:${reviewItems.length}:${picture.id}`,
        id: `${runId ?? 'run'}:${boardIndex}:${reviewItems.length}:${picture.id}`,
      question: buildKirsiPictureWordQuestion(picture),
      userAnswer: selected.word,
      correctAnswer: 0,
      isCorrect: ok,
      kind: 'choice',
      image: picture.image,
      selectedWord: selected.word,
        correctWord: picture.word,
        vocabularyId: picture.id
    };
    setReviewItems((prev) => [...prev, item]);

    if (ok) {
      setScore((value) => value + 1);
      setStreak((value) => value + 1);
      return;
    }

    endedRef.current = true;
    setWrongMatch({ picture, selected });
    setEnded(true);
  };

  if (storageError) {
    return <RunnerPausedScreen variant='practice' mainClassName='container english-page reading-page' shellClassName='practice-shell english-shell reading-intro-shell' message={storageError} backHref='/kirsi' />;
  }

  if (exerciseActive === null) {
    return <main className='container english-page reading-page'><section className='practice-shell english-shell reading-intro-shell'>Laadin harjutust...</section></main>;
  }

  if (!exerciseActive) {
    return (
      <main className='container english-page reading-page'>
        <section className='practice-shell english-shell reading-intro-shell'>
          <Link className='practice-back-button' href='/kirsi'>&larr; Harjutused</Link>
          <header className='subject-header'>
            <div className='subject-emoji'>ABC</div>
            <h1>Harjutus ei ole praegu saadaval</h1>
          </header>
        </section>
      </main>
    );
  }

  if (!sessionReady && !idle) {
    return <main className='container english-page reading-page'><section className='practice-shell english-shell reading-intro-shell'>Laadin harjutust...</section></main>;
  }

  if (!started) {
    return (
      <main className='container english-page reading-page'>
        <section className='practice-shell english-shell reading-intro-shell'>
          <Link className='practice-back-button' href='/kirsi'>← Harjutused</Link>
          <header className='subject-header'>
            <div className='subject-emoji'>🖼️</div>
            <h1>Pilt ja sõna</h1>
          </header>
          <p className='reading-intro-text'>Ühenda pilt õige sõnaga.</p>
          <button type='button' className='start-button' onClick={startGame}>Alusta</button>
        </section>
      </main>
    );
  }

  if (ended) {
    return (
      <main className='english-page sprint-result-page reading-page'>
        {beatRecord ? <Celebration /> : null}
        <section className='sprint-result-panel'>
          <header className='sprint-result-header'>
            <div className='sprint-result-emoji' aria-hidden>🖼️</div>
            <h1 className='sprint-result-title'>Tulemus</h1>
            {beatRecord ? <p className='sprint-record-badge' role='status'><span aria-hidden>🏆</span> Uus rekord!</p> : null}
            <p className='sprint-result-subtitle'>Vaata õiget paari ja proovi soovi korral uuesti.</p>
          </header>
          <div className='sprint-result-stats-grid'>
            <article className='sprint-result-stat-card'>
              <p className='sprint-result-stat-label'>Skoor</p>
              <p className='sprint-result-stat-value'>{score}</p>
            </article>
            <article className='sprint-result-stat-card'>
              <p className='sprint-result-stat-label'>Jada</p>
              <p className='sprint-result-stat-value'>{streak}</p>
            </article>
            <article className='sprint-result-stat-card'>
              <p className='sprint-result-stat-label'>Aeg</p>
              <p className='sprint-result-stat-value'>{formatElapsed(elapsedSeconds)}</p>
            </article>
          </div>
          {wrongMatch ? (
            <section className='reading-correction-card'>
              <div className='reading-correction-picture' aria-label='Valitud pilt'>{wrongMatch.picture.image}</div>
              <p>Sinu valik: <strong>{wrongMatch.selected.word}</strong></p>
              <p>Õige vastus: <strong>{wrongMatch.picture.word}</strong></p>
            </section>
          ) : null}
          {reward ? (
            <section className='reading-correction-card sprint-reward-card'>
              <p>Teenitud: <strong>+{formatStars(reward.awardedAmount)} ⭐</strong></p>
              <p>Tähed kokku: <strong>{formatStars(reward.balanceAfter)} ⭐</strong></p>
              {reward.capReached && reward.awardedAmount === 0 ? <p>Tänane õppimise punktipiir on täis.</p> : null}
            </section>
          ) : null}
          <div className='sprint-result-actions'>
            <button className='sprint-primary-button' onClick={startGame}>▶ Proovi uuesti</button>
            <Link className='sprint-secondary-button' href='/kirsi'>← Harjutused</Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className='container english-page reading-page'>
      <section className='practice-shell english-shell'>
        {/* Leaving drops the round, so the top link asks first, like the
            button below (audit 4.12 #18). */}
        <button type='button' className='practice-back-button' onClick={() => setShowStopConfirm(true)}>← Katkesta</button>
        <div className='matching-hud'>
          <strong>Pilt ja sõna</strong>
          <span>Skoor: {score}</span>
          <span>Jada: {streak}</span>
          <span>Aeg: {formatElapsed(elapsedSeconds)}</span>
          <span>Parim: {Math.max(best, score)}</span>
        </div>
        <PictureWordSprintBoard
          pairs={boardPairs}
          layoutSeed={runSeed + boardIndex}
          state={boardState}
          onStateChange={setBoardState}
          onPair={recordPair}
          onBoardComplete={() => {
            if (endedRef.current) return;
            setBoardIndex((value) => value + 1);
          }}
        />
        <footer className='test-actions-panel'>
          {showStopConfirm ? (
            <StopConfirmPanel titleId='picture-word-stop-title' question='Kas soovid harjutuse lõpetada?' continueLabel='Jätka harjutust' confirmLabel='Jah, lõpeta' href='/kirsi' onContinue={() => setShowStopConfirm(false)} reveal />
          ) : (
            <button type='button' className='stop-button' onClick={() => setShowStopConfirm(true)}>Lõpeta harjutus</button>
          )}
        </footer>
      </section>
    </main>
  );
}
