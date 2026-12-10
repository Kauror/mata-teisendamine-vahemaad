'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { completedTodayFromHistory, ClientCompletionAttempt } from '@/lib/clientExerciseCompletion';
import { shuffleWithSeed as shuffle } from '@/lib/random';
import { formatStars } from '@/lib/formatStars';
import type { KiurReadingTask } from '@/lib/kiurReadingTasks';
import { pickKiurReadingRun } from '@/lib/kiurReadingRun';
import { getMergedExerciseHistory } from '@/lib/offline/api';
import { useExerciseActive } from '@/lib/offline/useExerciseActive';
import { useOfflineRunner } from '@/lib/offline/useOfflineRunner';
import RunnerPausedScreen from '@/lib/offline/RunnerPausedScreen';
import { StopConfirmPanel } from '@/app/components/StopConfirmPanel';

const RUN_LENGTH = 5;

type Phase = 'start' | 'reading' | 'question' | 'feedback' | 'result';

type SessionTask = KiurReadingTask & {
  shuffledOptions: string[];
};

type ReviewItem = {
  id: string;
  question: string;
  userAnswer: string;
  selectedAnswer: string;
  correctAnswer: number;
  correctAnswerText: string;
  isCorrect: boolean;
  kind: 'choice';
  choiceOptions: string[];
  text: string;
  sourceAuthor: string;
  sourceTitle: string;
  sourceCollection: string;
  evidenceText: string;
};

type ReadingRunnerState = {
  score: number;
  selectedAnswer: string;
  reviewItems: ReviewItem[];
  showStopConfirm: boolean;
};

type Reward = {
  awardedAmount: number;
  balanceAfter: number;
  capReached: boolean;
} | null;

// The text bank is large, so the page loads it after it opens (a precached
// chunk offline) and validates it once.
function loadValidKiurReadingTasks() {
  return import('@/lib/kiurReadingTasks').then((bank) => bank.getValidKiurReadingTasks());
}

function buildSession(validTasks: KiurReadingTask[]) {
  const seed = Date.now() + Math.floor(Math.random() * 100000);
  return pickKiurReadingRun(validTasks, seed, RUN_LENGTH)
    .map((task, index) => ({
      ...task,
      shuffledOptions: shuffle(task.options, seed + index * 7919)
    }));
}

function sourceLabel(task: Pick<KiurReadingTask, 'sourceAuthor' | 'sourceTitle' | 'sourceCollection'>) {
  return `Allikas: ${task.sourceAuthor}, "${task.sourceTitle}", ${task.sourceCollection}`;
}

export default function KiurReadingPage() {
  const [phase, setPhase] = useState<Phase>('start');
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState('');
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [reward, setReward] = useState<Reward>(null);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [doneToday, setDoneToday] = useState(false);
  const [validTasks, setValidTasks] = useState<KiurReadingTask[] | null>(null);
  const answerLockedRef = useRef(false);

  // null (still asking) counts as not active, as the old initial false did.
  const readingActive = useExerciseActive({ learner: 'kiur', exerciseId: 'kiur.reading.loe-ja-vasta', subject: 'lugemine', topic: 'loe-ja-vasta', category: 'Lugemine - loe ja vasta' });

  const runner = useOfflineRunner<SessionTask, ReviewItem, ReadingRunnerState>({
    identity: { learner: 'kiur', runnerId: 'kiur-reading', exerciseId: 'kiur.reading.loe-ja-vasta', subject: 'lugemine', topic: 'loe-ja-vasta', category: 'Lugemine - loe ja vasta' },
    // A run already in the URL reopens and finishes whatever the catalogue
    // says; only a new start waits for the exercise to be switched on.
    enabled: true,
    autoStart: false,
    newRun: () => ({
      questions: buildSession(validTasks ?? []),
      runnerState: { score: 0, selectedAnswer: '', reviewItems: [], showStopConfirm: false },
      currentPhase: 'reading'
    }),
    restore: (existing) => {
      const state = existing.runnerState;
      setIndex(existing.currentIndex);
      setPhase(existing.currentPhase as Phase);
      setScore(state.score);
      setSelectedAnswer(state.selectedAnswer);
      setReviewItems(state.reviewItems);
      setShowStopConfirm(state.showStopConfirm);
      answerLockedRef.current = existing.currentPhase === 'feedback';
    },
    onCreated: () => {
      setIndex(0);
      setScore(0);
      setSelectedAnswer('');
      setReviewItems([]);
      setReward(null);
      setShowStopConfirm(false);
      answerLockedRef.current = false;
      setPhase('reading');
    },
    questionId: (task) => task.id,
    track: () => ({
      progress: { currentIndex: index, currentPhase: phase, answers: reviewItems, runnerState: { score, selectedAnswer, reviewItems, showStopConfirm } },
      saveOn: [index, phase, reviewItems, score, selectedAnswer, showStopConfirm],
      timing: phase !== 'start' && phase !== 'result',
      finished: phase === 'result'
    }),
    autosaveWhen: phase !== 'start',
    checkpointWhen: phase !== 'start',
    finalPayload: (tasks) => ({ difficulty: 'Loe ja vasta', questionCount: tasks.length, score, questions: reviewItems }),
    onFinalized: (outcome) => setReward((outcome.reward as Reward) ?? null)
  });
  const { questions: session, sessionReady, idle, storageError } = runner;

  const current = session[index];
  const runCount = session.length;
  const isCorrect = Boolean(current && selectedAnswer === current.correctAnswer);

  useEffect(() => {
    let cancelled = false;
    void loadValidKiurReadingTasks()
      .catch(() => [])
      .then((tasks) => {
        if (!cancelled) setValidTasks(tasks);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    void getMergedExerciseHistory()
      .then((attempts) => setDoneToday(completedTodayFromHistory(attempts as ClientCompletionAttempt[], 'kiur', 'kiur.reading.loe-ja-vasta', { subject: 'lugemine', topic: 'loe-ja-vasta', category: 'Lugemine - loe ja vasta' })))
      .catch(() => setDoneToday(false));
  }, []);

  const startRun = () => {
    if (!readingActive || storageError) return;
    if (phase === 'result') {
      window.location.assign('/kiur/lugemine');
      return;
    }
    if (!(validTasks ?? []).length) return;
    runner.start();
  };

  const chooseAnswer = (answer: string) => {
    if (!current || phase !== 'question' || answerLockedRef.current || storageError) return;
    answerLockedRef.current = true;
    const correct = answer === current.correctAnswer;
    setSelectedAnswer(answer);
    if (correct) setScore((value) => value + 1);
    setReviewItems((items) => [...items, {
      id: current.id,
      question: current.question,
      userAnswer: answer,
      selectedAnswer: answer,
      correctAnswer: current.shuffledOptions.indexOf(current.correctAnswer),
      correctAnswerText: current.correctAnswer,
      isCorrect: correct,
      kind: 'choice',
      choiceOptions: current.shuffledOptions,
      text: current.text,
      sourceAuthor: current.sourceAuthor,
      sourceTitle: current.sourceTitle,
      sourceCollection: current.sourceCollection,
      evidenceText: current.evidenceText
    }]);
    setPhase('feedback');
  };

  const next = () => {
    if (storageError) return;
    if (index + 1 >= runCount) {
      setPhase('result');
      return;
    }
    setIndex((value) => value + 1);
    setSelectedAnswer('');
    answerLockedRef.current = false;
    setPhase('reading');
  };

  if (storageError) {
    return <RunnerPausedScreen variant='practice' mainClassName='container english-page kiur-reading-page' shellClassName='practice-shell english-shell kiur-reading-shell' message={storageError} backHref='/kiur' />;
  }

  if (!sessionReady && !idle) {
    return <main className='container english-page kiur-reading-page'><section className='practice-shell english-shell kiur-reading-shell'>Taastan harjutust...</section></main>;
  }

  if (phase === 'start') {
    const hasTasks = readingActive && (validTasks?.length ?? 0) > 0;
    return (
      <main className='container english-page kiur-reading-page'>
        <section className='practice-shell english-shell reading-intro-shell kiur-reading-shell'>
          <Link className='practice-back-button' href='/kiur'>← Harjutused</Link>
          <header className='subject-header'>
            <div className='subject-emoji'>📖</div>
            <h1>Lugemine</h1>
          </header>
          {hasTasks ? (
            <section className='english-mode-grid'>
              <article className='english-mode-card kiur-reading-start-card'>
                {doneToday ? <span className='done-today-marker' aria-label='Täna tehtud'>✓</span> : null}
                <span className='english-mode-icon' aria-hidden>📖</span>
                <strong>Loe ja vasta</strong>
                <span>Loe lühike tekst läbi ja vasta küsimusele.</span>
                <button type='button' className='start-button' onClick={startRun}>Alusta</button>
              </article>
            </section>
          ) : (
            <p className='reading-intro-text'>Lugemisharjutused tulevad peagi.</p>
          )}
        </section>
      </main>
    );
  }

  if (phase === 'result') {
    return (
      <main className='english-page sprint-result-page kiur-reading-page'>
        <section className='sprint-result-panel kiur-reading-result-panel'>
          <header className='sprint-result-header'>
            <div className='sprint-result-emoji' aria-hidden>📖</div>
            <h1 className='sprint-result-title'>Tulemus</h1>
            <p className='sprint-result-subtitle'>Õigeid vastuseid: {score} / {runCount}</p>
          </header>
          {reward ? (
            <section className='reading-correction-card sprint-reward-card'>
              <p>Teenitud: <strong>+{formatStars(reward.awardedAmount)} ⭐</strong></p>
              <p>Tähed kokku: <strong>{formatStars(reward.balanceAfter)} ⭐</strong></p>
              {reward.capReached && reward.awardedAmount === 0 ? <p>Tänane õppimise punktipiir on täis.</p> : null}
            </section>
          ) : null}
          <section className='kiur-reading-review-list'>
            {reviewItems.map((item, itemIndex) => (
              <article key={item.id} className={item.isCorrect ? 'kiur-reading-review-card correct' : 'kiur-reading-review-card wrong'}>
                <div className='kiur-reading-review-head'>
                  <strong>{itemIndex + 1}. {item.isCorrect ? 'Õige' : 'Vale vastus'}</strong>
                  <span>{sourceLabel(item)}</span>
                </div>
                <p className='kiur-reading-review-text'>{item.text}</p>
                <div className='answer-review-grid'>
                  <p className='answer-line'><span>Küsimus:</span> <strong>{item.question}</strong></p>
                  <p className='answer-line'><span>Sinu vastus:</span> <strong>{item.selectedAnswer}</strong></p>
                  <p className='answer-line'><span>Õige vastus:</span> <strong>{item.correctAnswerText}</strong></p>
                  {!item.isCorrect ? <p className='answer-line'><span>Tekstis oli kirjas:</span> <strong>{item.evidenceText}</strong></p> : null}
                </div>
              </article>
            ))}
          </section>
          <div className='sprint-result-actions'>
            <button className='sprint-primary-button' onClick={startRun}>Harjuta uuesti</button>
            <Link className='sprint-secondary-button' href='/kiur'>Harjutused</Link>
          </div>
        </section>
      </main>
    );
  }

  if (!current) return null;

  return (
    <main className='container english-page kiur-reading-page'>
      <section className='practice-shell english-shell kiur-reading-shell'>
        <Link className='practice-back-button' href='/kiur'>← Harjutused</Link>
        <div className='matching-hud'>
          <strong>Loe ja vasta</strong>
          <span>{index + 1} / {runCount}</span>
          <span>Õigeid: {score}</span>
        </div>

        {phase === 'reading' ? (
          <section className='kiur-reading-card'>
            <p className='question-eyebrow'>Loe tekst läbi</p>
            <p className='kiur-reading-text'>{current.text}</p>
            <p className='kiur-reading-source'>{sourceLabel(current)}</p>
            <button type='button' className='start-button' onClick={() => {
              answerLockedRef.current = false;
              setPhase('question');
            }}>Olen lugenud</button>
          </section>
        ) : null}

        {phase === 'question' ? (
          <section className='kiur-reading-card'>
            <p className='question-eyebrow'>{index + 1} / {runCount}</p>
            <h1 className='kiur-reading-question'>{current.question}</h1>
            <div className='kiur-reading-options'>
              {current.shuffledOptions.map((option) => (
                <button key={option} type='button' className='choice-answer-button' onClick={() => chooseAnswer(option)}>
                  {option}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {phase === 'feedback' ? (
          <section className={isCorrect ? 'kiur-reading-feedback correct' : 'kiur-reading-feedback wrong'}>
            <h1>{isCorrect ? 'Õige' : `Õige vastus: ${current.correctAnswer}`}</h1>
            {!isCorrect ? (
              <>
                <p>Tekstis oli kirjas:</p>
                <strong>{current.evidenceText}</strong>
              </>
            ) : null}
            <button type='button' className='start-button' onClick={next}>Järgmine</button>
          </section>
        ) : null}

        <footer className='test-actions-panel'>
          {showStopConfirm ? (
            <StopConfirmPanel titleId='kiur-reading-stop-title' question='Kas soovid harjutuse lõpetada?' continueLabel='Jätka harjutust' confirmLabel='Jah, lõpeta' href='/kiur' onContinue={() => setShowStopConfirm(false)} />
          ) : (
            <button type='button' className='stop-button' onClick={() => setShowStopConfirm(true)}>Lõpeta harjutus</button>
          )}
        </footer>
      </section>
    </main>
  );
}
