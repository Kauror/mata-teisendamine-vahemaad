'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { shuffleWithSeed as shuffle } from '@/lib/random';
import { formatStars } from '@/lib/formatStars';
import { buildFirstSoundSession, KirsiFirstSoundTask } from '@/lib/kirsiFirstSoundTasks';
import type { RunnerSessionV3 } from '@/lib/offline/records';
import { useOfflineRunner } from '@/lib/offline/useOfflineRunner';
import { useExerciseActive } from '@/lib/offline/useExerciseActive';
import RunnerPausedScreen from '@/lib/offline/RunnerPausedScreen';
import { StopConfirmPanel } from '@/app/components/StopConfirmPanel';

const QUESTION_COUNT = 10;

type Reward = {
  awardedAmount: number;
  balanceAfter: number;
  capReached: boolean;
} | null;

type ReviewItem = {
  id: string;
  question: string;
  userAnswer: string;
  correctAnswer: number;
  isCorrect: boolean;
  kind: 'choice';
  choiceOptions: string[];
  image: string;
  word: string;
  correctLetter: string;
  selectedLetter: string;
  hintUsed: boolean;
};

type FirstSoundRunnerState = {
  score: number;
  hintCount: number;
  hintVisible: boolean;
  selectedLetter: string | null;
  reviewItems: ReviewItem[];
  showStopConfirm: boolean;
};

type FirstSoundSession = RunnerSessionV3<KirsiFirstSoundTask, ReviewItem, FirstSoundRunnerState, null>;

// No letter more than twice a session (see buildFirstSoundSession).
function buildSession(seed: number) {
  return buildFirstSoundSession(seed, QUESTION_COUNT);
}

function getChoiceOptions(task: KirsiFirstSoundTask, seed: number) {
  const choices = task.options.includes(task.correctLetter)
    ? Array.from(new Set(task.options))
    : [task.correctLetter, ...task.options.filter((letter) => letter !== task.correctLetter)].slice(0, task.options.length);

  return shuffle(choices, seed);
}

export default function KirsiFirstSoundPage() {
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [hintCount, setHintCount] = useState(0);
  const [hintVisible, setHintVisible] = useState(false);
  const [selectedLetter, setSelectedLetter] = useState<string | null>(null);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [reward, setReward] = useState<Reward>(null);
  const [showStopConfirm, setShowStopConfirm] = useState(false);

  const exerciseActive = useExerciseActive({ learner: 'kirsi', exerciseId: 'kirsi.reading.esimene-haalik', subject: 'lugemine', topic: 'esimene-haalik', category: 'Lugemine - esimene häälik' });

  const runner = useOfflineRunner<KirsiFirstSoundTask, ReviewItem, FirstSoundRunnerState>({
    identity: { learner: 'kirsi', runnerId: 'kirsi-first-sound', exerciseId: 'kirsi.reading.esimene-haalik', subject: 'lugemine', topic: 'esimene-haalik', category: 'Lugemine - esimene häälik' },
    enabled: exerciseActive === true,
    newRun: (nextSeed) => {
      const questions = buildSession(nextSeed);
      return {
        questions,
        optionOrder: Object.fromEntries(questions.map((task, taskIndex) => [task.id, getChoiceOptions(task, nextSeed + taskIndex * 1777)])),
        runnerState: { score: 0, hintCount: 0, hintVisible: false, selectedLetter: null, reviewItems: [], showStopConfirm: false }
      };
    },
    restore: (existing: FirstSoundSession) => {
      const state = existing.runnerState;
      setIndex(existing.currentIndex);
      setScore(state.score);
      setHintCount(state.hintCount);
      setHintVisible(state.hintVisible);
      setSelectedLetter(state.selectedLetter);
      setReviewItems(state.reviewItems);
      setShowStopConfirm(state.showStopConfirm);
    },
    questionId: (task) => task.id,
    track: (tasks) => ({
      progress: {
        currentIndex: index,
        currentPhase: index >= tasks.length && tasks.length ? 'result' : selectedLetter ? 'feedback' : 'question',
        answers: reviewItems,
        runnerState: { score, hintCount, hintVisible, selectedLetter, reviewItems, showStopConfirm }
      },
      saveOn: [hintCount, hintVisible, index, reviewItems, score, selectedLetter, tasks.length, showStopConfirm],
      timing: index < tasks.length,
      finished: tasks.length > 0 && index >= tasks.length
    }),
    finalPayload: (tasks) => ({ questionCount: tasks.length, score, questions: reviewItems }),
    onFinalized: (outcome) => setReward((outcome.reward as Reward) ?? null)
  });
  const { seed, questions: session, sessionReady, storageError } = runner;
  const optionOrder = useMemo(() => (runner.optionOrder ?? {}) as Record<string, string[]>, [runner.optionOrder]);
  const current: KirsiFirstSoundTask | undefined = session[index];
  const answered = selectedLetter !== null;
  const isCorrect = Boolean(current && selectedLetter === current.correctLetter);
  const options = useMemo(() => current ? (optionOrder[current.id] ?? current.options) : [], [current, optionOrder]);

  const reset = () => {
    window.location.assign('/kirsi/lugemine/esimene-haalik');
  };

  const chooseLetter = (letter: string) => {
    if (exerciseActive !== true || !current || answered || storageError) return;
    const correct = letter === current.correctLetter;
    const orderedOptions = options.length ? options : current.options;
    setSelectedLetter(letter);
    if (correct) setScore((value) => value + 1);
    setReviewItems((items) => [...items, {
      id: current.id,
      question: `${current.image} — esimene häälik`,
      userAnswer: letter,
      correctAnswer: orderedOptions.indexOf(current.correctLetter),
      isCorrect: correct,
      kind: 'choice',
      choiceOptions: orderedOptions,
      image: current.image,
      word: current.word,
      correctLetter: current.correctLetter,
      selectedLetter: letter,
      hintUsed: hintVisible
    }]);
  };

  const showHint = () => {
    if (exerciseActive !== true || hintVisible || answered || storageError) return;
    setHintVisible(true);
    setHintCount((value) => value + 1);
  };

  const next = () => {
    if (storageError) return;
    setIndex((value) => value + 1);
    setHintVisible(false);
    setSelectedLetter(null);
  };

  if (storageError) {
    return <RunnerPausedScreen variant='practice' mainClassName='container english-page reading-page' shellClassName='practice-shell english-shell first-sound-shell' message={storageError} backHref='/kirsi' />;
  }

  if (exerciseActive === null || seed === null || !sessionReady) {
    return <main className='container english-page reading-page'><section className='practice-shell english-shell first-sound-shell'>Laadin harjutust...</section></main>;
  }

  if (!exerciseActive) {
    return (
      <main className='container english-page reading-page'>
        <section className='practice-shell english-shell first-sound-shell'>
          <Link className='practice-back-button' href='/kirsi'>&larr; Harjutused</Link>
          <header className='subject-header'>
            <div className='subject-emoji'>ABC</div>
            <h1>Harjutus ei ole praegu saadaval</h1>
          </header>
        </section>
      </main>
    );
  }

  if (session.length > 0 && index >= session.length) {
    return (
      <main className='english-page sprint-result-page reading-page'>
        <section className='sprint-result-panel'>
          <header className='sprint-result-header'>
            <div className='sprint-result-emoji' aria-hidden>🔤</div>
            <h1 className='sprint-result-title'>Tulemus</h1>
            <p className='sprint-result-subtitle'>Harjutus on lõpetatud.</p>
          </header>
          <div className='sprint-result-stats-grid'>
            <article className='sprint-result-stat-card'>
              <p className='sprint-result-stat-label'>Õigeid</p>
              <p className='sprint-result-stat-value'>{score}/{QUESTION_COUNT}</p>
            </article>
            <article className='sprint-result-stat-card'>
              <p className='sprint-result-stat-label'>Vihjeid kasutatud</p>
              <p className='sprint-result-stat-value'>{hintCount}</p>
            </article>
            <article className='sprint-result-stat-card'>
              <p className='sprint-result-stat-label'>Tähed</p>
              <p className='sprint-result-stat-value'>{reward ? `+${formatStars(reward.awardedAmount)}` : '...'}</p>
            </article>
          </div>
          {reward ? (
            <section className='reading-correction-card sprint-reward-card'>
              <p>Tähed kokku: <strong>{formatStars(reward.balanceAfter)} ⭐</strong></p>
              {reward.capReached && reward.awardedAmount === 0 ? <p>Tänane õppimise punktipiir on täis.</p> : null}
            </section>
          ) : null}
          <div className='sprint-result-actions'>
            <button className='sprint-primary-button' onClick={reset}>▶ Proovi uuesti</button>
            <Link className='sprint-secondary-button' href='/kirsi'>← Harjutused</Link>
          </div>
        </section>
      </main>
    );
  }

  if (!current) return null;

  return (
    <main className='container english-page reading-page'>
      <section className='practice-shell english-shell first-sound-shell'>
        <div className='practice-top-row'>
          <Link className='practice-back-button' href='/kirsi'>← Harjutused</Link>
          <span className='practice-top-label'>Esimene häälik {index + 1}/{QUESTION_COUNT}</span>
        </div>
        <section className='first-sound-card'>
          <p className='question-eyebrow'>Mis on pildil oleva sõna esimene häälik?</p>
          <div className='first-sound-image' aria-label='Pilt'>{current.image}</div>
          <p className='first-sound-instruction'>Märgi õige täht.</p>
          <div className='first-sound-hint-row'>
            {hintVisible || answered ? <strong className='first-sound-word'>{current.word}</strong> : <button type='button' className='settings-toggle' onClick={showHint}>Näita sõna</button>}
          </div>
          <div className='first-sound-options'>
            {options.map((letter) => {
              const isSelected = selectedLetter === letter;
              const isAnswer = answered && letter === current.correctLetter;
              const isWrong = answered && isSelected && letter !== current.correctLetter;
              return (
                <button
                  key={letter}
                  type='button'
                  className={`first-sound-option ${isAnswer ? 'correct' : ''} ${isWrong ? 'wrong' : ''}`}
                  disabled={answered}
                  onClick={() => chooseLetter(letter)}
                >
                  {letter}
                </button>
              );
            })}
          </div>
          {answered ? (
            <div className={`first-sound-feedback ${isCorrect ? 'correct' : 'wrong'}`}>
              <strong>{isCorrect ? 'Õige!' : `Õige täht on ${current.correctLetter}.`}</strong>
              {!isCorrect ? <span>Sina valisid: {selectedLetter}</span> : null}
            </div>
          ) : null}
          <button type='button' className='start-button' disabled={!answered} onClick={next}>Järgmine</button>
        </section>
        <footer className='test-actions-panel'>
          {showStopConfirm ? (
            <StopConfirmPanel titleId='first-sound-stop-title' question='Kas soovid harjutuse lõpetada?' continueLabel='Jätka harjutust' confirmLabel='Jah, lõpeta' href='/kirsi' onContinue={() => setShowStopConfirm(false)} />
          ) : (
            <button type='button' className='stop-button' onClick={() => setShowStopConfirm(true)}>Lõpeta harjutus</button>
          )}
        </footer>
      </section>
    </main>
  );
}
