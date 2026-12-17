'use client';

import { isLearner } from '@/lib/shared/types';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Difficulty, GeneratedQuestion } from '@/lib/types';
import { validateAnswerInput } from '@/lib/validation';
import AnalogClockVisual from '@/app/components/AnalogClockVisual';
import { ShapeVisual } from '@/app/components/visuals/CircleVisual';
import { getAdaptiveMathDifficulty, getCatalogueExercise } from '@/lib/offline/api';
import type { RunnerSessionV3 } from '@/lib/offline/records';
import { getOfflineRunnerCapability } from '@/lib/offline/capabilities';
import { useExerciseActive } from '@/lib/offline/useExerciseActive';
import { resultHref, useOfflineRunner } from '@/lib/offline/useOfflineRunner';
import RunnerPausedScreen from '@/lib/offline/RunnerPausedScreen';
import { buildMathQuestionResults, mathChoiceLabels, type MathAnswerSnapshot } from '@/lib/mathResults';
import { verifyMathTextAnswer } from '@/lib/shared/answerVerification';
import { composeTextAnswer, textAnswerFields, textAnswerValues } from '@/lib/textAnswerFields';
import { isSupportedMathGeneratorVersion } from '@/lib/exercises/mathGeneratorVersion';
import { isAdaptiveMathTopic, isDifficulty } from '@/lib/mathDifficulty';
import { buildMathOptionOrder, displayedMathOptions, type MathOptionOrder } from '@/lib/mathOptionOrder';
import { StopConfirmPanel } from '@/app/components/StopConfirmPanel';

type MathRunnerState = {
  answers: string[];
  orderingAnswers: string[][];
  choiceAnswers: string[];
  countingFeedback: { answer: string; isCorrect: boolean } | null;
  textFeedback: { answer: string; isCorrect: boolean } | null;
  showStopConfirm: boolean;
  // The level the run was generated at. Absent in runs paused before adaptive
  // difficulty existed, which were all Lihtne.
  difficulty?: Difficulty;
};

type MathSession = RunnerSessionV3<GeneratedQuestion, string, MathRunnerState, null>;

const choiceLabels = mathChoiceLabels;

function CountingObjectGrid({ question }: { question: GeneratedQuestion }) {
  if (question.type !== 'counting' || !question.emoji || !question.count) return null;
  const items = Array.from({ length: question.count }, (_, index) => index);
  return (
    <div className='counting-object-grid' aria-label={`${question.count} ${question.objectLabel ?? 'asja'}`}>
      {items.map((item) => <span key={item}>{question.emoji}</span>)}
    </div>
  );
}

function normalizeNumberEntry(value: string) {
  const compact = value.replace(/\s/g, '').replace(',', '.');
  if (!/^\d*(?:\.\d*)?$/.test(compact)) return null;
  return compact.replace('.', ',');
}

function TestPageContent() {
  const params = useSearchParams();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const learner = params.get('learner') || '';
  const subject = params.get('subject') || '';
  const topic = params.get('topic') || '';
  const categoryParam = params.get('category') || 'Teisendamine';
  const exerciseIdParam = params.get('exerciseId');
  const requestedCount = Number(params.get('count'));
  const count = topic === 'tekstulesanded' || categoryParam === 'Tekstülesanded'
    ? 5
    : Number.isSafeInteger(requestedCount) && requestedCount >= 1 && requestedCount <= 15 ? requestedCount : 15;
  const seed = Number(params.get('seed') || 1);

  const isKirsiMath = learner === 'kirsi' && subject === 'matemaatika';
  const baseSelectionUrl = learner === 'kirsi' ? '/kirsi' : learner === 'kiur' ? '/kiur' : '/';

  // Kiur's generated topics adapt to his results (mathDifficulty.ts); the level
  // is fixed when the run is created and travels with it.
  const [difficulty, setDifficulty] = useState<Difficulty>('Lihtne');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [orderingAnswers, setOrderingAnswers] = useState<string[][]>([]);
  const [choiceAnswers, setChoiceAnswers] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [countingFeedback, setCountingFeedback] = useState<{ answer: string; isCorrect: boolean } | null>(null);
  const [textFeedback, setTextFeedback] = useState<{ answer: string; isCorrect: boolean } | null>(null);
  // The answers as they stood when "Lõpeta" was pressed (the last one read
  // from the input field); set when the run is finished.
  const [finalAnswers, setFinalAnswers] = useState<MathAnswerSnapshot | null>(null);
  const learnerId: 'kiur' | 'kirsi' | null = isLearner(learner) ? learner : null;

  // Only the catalogue-managed subjects are gated; anything else is allowed.
  const exerciseActive = useExerciseActive({
    learner: learnerId,
    enabled: subject === 'matemaatika' || subject === 'inglise-keel' || subject === 'lugemine',
    exerciseId: exerciseIdParam,
    subject,
    topic,
    category: categoryParam,
    isActive: (body) => (body.exercises ?? []).some((exercise) => {
      if (exerciseIdParam && exercise.id) return exercise.id === exerciseIdParam;
      if (exercise.subject !== subject) return false;
      if (subject === 'matemaatika') {
        if (learner === 'kirsi') return exercise.topic === topic && exercise.category === categoryParam;
        return exercise.topic === topic;
      }
      return exercise.topic === topic || exercise.category === categoryParam;
    })
  });
  const exerciseAvailability = exerciseActive === null ? 'loading' : exerciseActive ? 'allowed' : 'blocked';
  // A run already in the URL reopens once availability is known; a new one
  // is made only for an exercise that is switched on.
  const runner = useOfflineRunner<GeneratedQuestion, string, MathRunnerState>({
    identity: { learner: learnerId, runnerId: 'math', exerciseId: exerciseIdParam, subject: subject || null, topic, category: categoryParam },
    enabled: exerciseAvailability !== 'loading',
    autoStart: exerciseAvailability === 'allowed',
    seed,
    networkMessage: 'Ühenda seade internetiga, et matemaatikaharjutused ette valmistada.',
    keepRunGeneratorVersion: true,
    newRun: async (runSeed) => {
      const catalogueExercise = learnerId
        ? await getCatalogueExercise(learnerId, { exerciseId: exerciseIdParam, subject, topic, category: categoryParam })
        : null;
      const resolvedExerciseId = exerciseIdParam ?? catalogueExercise?.id ?? null;
      if (learnerId && !resolvedExerciseId) throw new Error('Harjutuse kataloogikirjet ei leitud.');
      const capability = getOfflineRunnerCapability('math');
      if (!capability) throw new Error('Matemaatikaharjutuse võrguühenduseta leping puudub.');
      const currentVersion = capability.generatorVersion;
      if (!isSupportedMathGeneratorVersion(currentVersion)) throw new Error('Matemaatikaharjutuse küsimuste versioon ei ole toetatud.');
      const runDifficulty: Difficulty = learnerId && isAdaptiveMathTopic(learnerId, topic) ? await getAdaptiveMathDifficulty(learnerId, topic) : 'Lihtne';
      // Only the learner's own generator loads, and only for a new run (a
      // precached chunk offline): Kiur's carries his text-problem bank.
      const generated = isKirsiMath
        ? (await import('@/lib/exercises/kirsiMath')).generateKirsiSession(categoryParam as never, count, runSeed, currentVersion)
        : (await import('@/lib/exercises/kiurMath')).generateKiurMathSession(topic, categoryParam, runDifficulty, count, runSeed, currentVersion);
      const emptyAnswers = Array(generated.length).fill('');
      return {
        questions: generated,
        exerciseId: resolvedExerciseId,
        optionOrder: buildMathOptionOrder(generated, runSeed),
        runnerState: {
          answers: emptyAnswers,
          orderingAnswers: Array.from({ length: generated.length }, () => [] as string[]),
          choiceAnswers: emptyAnswers,
          countingFeedback: null,
          textFeedback: null,
          showStopConfirm: false,
          difficulty: runDifficulty
        }
      };
    },
    // A new run and a saved one set the page the same way; a run that
    // already existed for this id keeps its own level.
    restore: (existing) => restoreRun(existing),
    onCreated: (created) => restoreRun(created),
    questionId: (question) => question.id,
    track: () => ({
      progress: { currentIndex: index, currentPhase: countingFeedback || textFeedback ? 'feedback' : 'question', answers, runnerState: { answers, orderingAnswers, choiceAnswers, countingFeedback, textFeedback, showStopConfirm, difficulty } },
      saveOn: [answers, choiceAnswers, countingFeedback, difficulty, index, orderingAnswers, showStopConfirm, textFeedback],
      timing: true,
      finished: finalAnswers !== null
    }),
    checkpointWhen: finalAnswers === null,
    minimumSeconds: 0,
    finalPayload: (runQuestions) => {
      // Local-first: saved on the device and the session cleared BEFORE any
      // network, then synced best-effort. The result shows online or off.
      const results = buildMathQuestionResults(runQuestions, finalAnswers!);
      return { difficulty, questionCount: results.length, score: results.filter((r) => r.isCorrect).length, questions: results };
    },
    onFinalized: (outcome) => router.push(resultHref(outcome, true))
  });
  const { questions, sessionReady, idle, storageError } = runner;
  const optionOrder = runner.optionOrder as MathOptionOrder | null;
  const isSaving = finalAnswers !== null && !storageError;

  function restoreRun(session: MathSession) {
    const stored = session.questions;
    const state = session.runnerState;
    setDifficulty(isDifficulty(state?.difficulty) ? state.difficulty : 'Lihtne');
    setAnswers(state.answers?.length === stored.length ? state.answers : Array(stored.length).fill(''));
    setChoiceAnswers(state.choiceAnswers?.length === stored.length ? state.choiceAnswers : Array(stored.length).fill(''));
    setOrderingAnswers(state.orderingAnswers?.length === stored.length ? state.orderingAnswers : Array.from({ length: stored.length }, () => []));
    setIndex(Math.min(session.currentIndex ?? 0, stored.length - 1));
    setCountingFeedback(state.countingFeedback);
    setTextFeedback(state.textFeedback);
    setShowStopConfirm(state.showStopConfirm);
  }

  useEffect(() => setError(''), [index]);

  const current = questions[index];
  // The ± key only where this session has a negative answer somewhere (none
  // of today's generators make one), so a first-grader's sum shows no minus.
  // Decided for the whole session, so the key never hints at one answer.
  const sessionHasNegative = questions.some((question) => question.correctAnswer < 0 || (question.correctAnswers ?? []).some((value) => value < 0));
  const cards = current?.orderingCards ?? [];
  const selected = orderingAnswers[index] ?? [];
  const selectedSet = new Set(selected);
  const isChoiceQuestion = current?.kind === 'choice';
  const isCountingQuestion = current?.type === 'counting';
  const isClockQuestion = current?.type === 'clock';
  const isTextQuestion = current?.kind === 'text';
  const currentTextFields = current && isTextQuestion ? textAnswerFields(current) : null;

  const getCurrentAnswer = () => {
    if (current.kind === 'ordering') return orderingAnswers[index]?.join('|') ?? '';
    if (isChoiceQuestion) return choiceAnswers[index] ?? '';
    if (isTextQuestion && currentTextFields) return answers[index] ?? '';
    return inputRef.current?.value ?? answers[index] ?? '';
  };

  // Flip the sign of the numeric answer. `inputMode='decimal'` never exposes a
  // minus key on mobile, so this button is the way to enter negative answers.
  const toggleSign = () => {
    if (storageError) return;
    const copy = [...answers];
    const cur = copy[index] ?? '';
    copy[index] = cur.startsWith('-') ? cur.slice(1) : `-${cur}`;
    setAnswers(copy);
    inputRef.current?.focus();
  };

  const chooseCountingAnswer = (answer: string) => {
    if (!current || !isCountingQuestion || countingFeedback || storageError) return;
    const correct = choiceLabels(current).includes(answer);
    const next = [...choiceAnswers];
    next[index] = answer;
    setChoiceAnswers(next);
    setCountingFeedback({ answer, isCorrect: correct });
    setError('');
  };

  if (storageError) return <RunnerPausedScreen variant='test' message={storageError} backHref={baseSelectionUrl} />;
  if (exerciseAvailability === 'loading' || (!sessionReady && !idle)) return <main className='test-page'><section className='test-shell'><section className='question-card'>Taastan harjutust...</section></section></main>;
  if (exerciseAvailability === 'blocked' && !questions.length) return <main className='test-page'><section className='test-shell'><section className='question-card'><h2>Harjutus ei ole saadaval</h2><p>See harjutus ei ole praegu aktiivne.</p><button type='button' className='btn' onClick={() => router.push(baseSelectionUrl)}>Tagasi</button></section></section></main>;
  if (!current) return <main className='test-page'><section className='test-shell'><section className='question-card'><h2>Harjutus ei ole saadaval</h2><p>Valitud teemat ei leitud.</p><button type='button' className='btn' onClick={() => router.push(baseSelectionUrl)}>Tagasi</button></section></section></main>;

  const handleSubmit = () => {
    if (isSaving) return;
    setShowStopConfirm(false);

    if (current.kind === 'ordering') {
      if (selected.length !== cards.length) return setError('Vali kõik kaardid õigesse järjekorda.');
    } else if (isCountingQuestion) {
      if (!countingFeedback) return setError('Vali vastus.');
    } else if (isTextQuestion) {
      if (!textFeedback) {
        const currentAnswer = getCurrentAnswer();
        const copy = [...answers];
        copy[index] = currentAnswer;
        setAnswers(copy);
        const missingTextAnswer = currentTextFields
          ? textAnswerValues(currentAnswer, currentTextFields).some((value) => !value.trim())
          : !currentAnswer.trim();
        if (missingTextAnswer) {
          setError('Sisesta vastus enne jätkamist.');
          inputRef.current?.focus();
          return;
        }
        setTextFeedback({ answer: currentAnswer, isCorrect: verifyMathTextAnswer(current, currentAnswer) });
        setError('');
        return;
      }
    } else if (isChoiceQuestion) {
      if (!choiceAnswers[index]) return setError('Vali vastus.');
    } else {
      const currentAnswer = getCurrentAnswer();
      const copy = [...answers]; copy[index] = currentAnswer; setAnswers(copy);
      const err = validateAnswerInput(currentAnswer);
      if (err) { setError(err === 'Palun sisesta vastus.' ? 'Sisesta vastus enne jätkamist.' : err); inputRef.current?.focus(); return; }
    }

    const answersNow = [...answers];
    if (current.kind !== 'ordering' && !isChoiceQuestion) answersNow[index] = getCurrentAnswer();
    const answerSnapshot: MathAnswerSnapshot = {
      answers: answersNow,
      orderingAnswers: orderingAnswers.map((answer) => [...answer]),
      choiceAnswers: [...choiceAnswers]
    };
    setAnswers(answersNow);
    setError('');
    if (index < count - 1) {
      setCountingFeedback(null);
      setTextFeedback(null);
      return setIndex((v) => v + 1);
    }

    setFinalAnswers(answerSnapshot);
  };

  const handleStopConfirm = () => {
    router.push(baseSelectionUrl);
  };

  const percent = Math.round(((index + 1) / count) * 100);

  return (
    <main className='test-page'>
      <section className='test-shell'>

        <section className='test-progress-card'>
          <div className='progress-row'><strong>Küsimus {index + 1} / {count}{learnerId && isAdaptiveMathTopic(learnerId, topic) ? ` · ${difficulty}` : ''}</strong><span>{percent}%</span></div>
          <div className='progress-track'><span style={{ width: `${percent}%` }} /></div>
        </section>

        <section className='question-card'>
          <p className='question-eyebrow'>Vasta küsimusele</p>
          <h1 className='question-text'>{current.question}</h1>
          <CountingObjectGrid question={current} />
          {isClockQuestion && current.clockHour != null && current.clockMinutes != null && (
            <div className='clock-question-visual'>
              <AnalogClockVisual hour={current.clockHour} minutes={current.clockMinutes} />
            </div>
          )}
          {!isKirsiMath && <ShapeVisual question={current} />}
          <div className='answer-area'>
            {current.kind === 'ordering' ? (
              <div className='ordering-panel'>
                <p>Sinu järjestus</p>
                <p>Vali kõik kaardid õigesse järjekorda.</p>
                <div className='row ordering-available'>
                  {cards.filter((c) => !selectedSet.has(c.id)).map((c) => <button type='button' key={c.id} className='chip' onClick={() => setOrderingAnswers((prev) => { const next = [...prev]; next[index] = [...(next[index] ?? []), c.id]; return next; })}>{c.label}</button>)}
                </div>
                <div className='ordering-list'>
                  {selected.map((id, pos) => {
                    const card = cards.find((c) => c.id === id); if (!card) return null;
                    return <div key={id} className='ordering-item'><strong>{pos + 1}. {card.label}</strong><div className='row'><button type='button' className='chip ordering-move-button' aria-label='Liiguta üles' title='Liiguta üles' onClick={() => setOrderingAnswers((prev) => { const next=[...prev]; const arr=[...(next[index]??[])]; if(pos>0)[arr[pos-1],arr[pos]]=[arr[pos],arr[pos-1]]; next[index]=arr; return next; })}>↑</button><button type='button' className='chip ordering-move-button' aria-label='Liiguta alla' title='Liiguta alla' onClick={() => setOrderingAnswers((prev) => { const next=[...prev]; const arr=[...(next[index]??[])]; if(pos<arr.length-1)[arr[pos+1],arr[pos]]=[arr[pos],arr[pos+1]]; next[index]=arr; return next; })}>↓</button><button type='button' className='chip danger' onClick={() => setOrderingAnswers((prev) => { const next=[...prev]; next[index]=(next[index]??[]).filter((x)=>x!==id); return next; })}>Eemalda</button></div></div>;
                  })}
                </div>
                <button type='button' className='danger' onClick={() => setOrderingAnswers((prev) => { const next = [...prev]; next[index] = []; return next; })}>Tühjenda valik</button>
              </div>
            ) : isChoiceQuestion ? (
              <div className='choice-answer-grid' onKeyDown={(e) => { if (e.key === 'Enter' && choiceAnswers[index]) { e.preventDefault(); void handleSubmit(); } }}>
                {(current.choiceOptions?.length ? displayedMathOptions(current, optionOrder) : ['<', '=', '>']).map((sign) => <button type='button' key={sign} aria-pressed={choiceAnswers[index] === sign} disabled={Boolean(countingFeedback)} className={choiceAnswers[index] === sign ? 'choice-answer-button selected' : 'choice-answer-button'} onClick={() => { if (isCountingQuestion) { chooseCountingAnswer(sign); return; } const next = [...choiceAnswers]; next[index] = sign; setChoiceAnswers(next); }}>{sign}</button>)}
              </div>
            ) : isTextQuestion && currentTextFields ? (
              <div className={currentTextFields.length > 1 ? 'answer-input-row split-answer-row' : 'answer-input-row'}>
                {currentTextFields.map((field, fieldIndex) => {
                  const values = textAnswerValues(answers[index] ?? '', currentTextFields);
                  return (
                    <label className='split-answer-field' key={`${field.unit}-${fieldIndex}`}>
                      <input
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleSubmit(); } }}
                        ref={fieldIndex === 0 ? inputRef : undefined}
                        aria-label={`Vastus ${field.unit}`}
                        aria-describedby={error ? 'vastuse-viga' : undefined}
                        className={error ? 'answer-input input-error' : 'answer-input'}
                        inputMode='decimal'
                        value={values[fieldIndex] ?? ''}
                        disabled={Boolean(textFeedback)}
                        onChange={(e) => {
                          const nextValue = normalizeNumberEntry(e.target.value);
                          if (nextValue === null) return;
                          const nextValues = textAnswerValues(answers[index] ?? '', currentTextFields);
                          nextValues[fieldIndex] = nextValue;
                          const copy = [...answers];
                          copy[index] = composeTextAnswer(currentTextFields, nextValues);
                          setAnswers(copy);
                        }}
                        placeholder='Number'
                      />
                      <strong className='answer-unit-pill'>{field.unit}</strong>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className='answer-input-row'>
                <div className='answer-entry'>
                  {!isTextQuestion && sessionHasNegative && (
                    <button type='button' className='answer-sign-toggle' aria-label='Muuda märki (miinus/pluss)' aria-pressed={(answers[index] ?? '').startsWith('-')} disabled={isTextQuestion && Boolean(textFeedback)} onClick={toggleSign}>±</button>
                  )}
                  <input onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleSubmit(); } }} ref={inputRef} aria-label='Vastus' aria-describedby={error ? 'vastuse-viga' : undefined} className={error ? 'answer-input input-error' : 'answer-input'} inputMode={isTextQuestion ? 'text' : 'decimal'} value={answers[index] ?? ''} disabled={isTextQuestion && Boolean(textFeedback)} onChange={(e) => { const next = e.target.value; if (isTextQuestion || /^-?\d*([,.]\d*)?$/.test(next)) { const copy = [...answers]; copy[index] = next; setAnswers(copy); } }} placeholder={isTextQuestion ? 'Sisesta vastus' : 'Sisesta number'} />
                </div>
                {!isKirsiMath && current.expectedUnit && <strong className='answer-unit-pill'>{current.expectedUnit}</strong>}
              </div>
            )}
          </div>
          {isCountingQuestion && countingFeedback ? (
            <div className={`counting-feedback ${countingFeedback.isCorrect ? 'correct' : 'wrong'}`}>
              <strong>{countingFeedback.isCorrect ? 'Õige!' : `Õige vastus on ${current.correctAnswerText ?? choiceLabels(current)[0]}.`}</strong>
              <span>{current.explanation}</span>
            </div>
          ) : null}
          {isTextQuestion && textFeedback ? (
            <div className={`counting-feedback ${textFeedback.isCorrect ? 'correct' : 'wrong'}`}>
              <strong>{textFeedback.isCorrect ? 'Õige!' : `Õige vastus on ${current.correctAnswerText}.`}</strong>
              <span>{current.explanation}</span>
            </div>
          ) : null}
        </section>

        {error && <p id='vastuse-viga' className='test-error'>{error}</p>}

        <footer className='test-actions-panel'>
          <button type='button' className='next-button' onClick={handleSubmit} disabled={isSaving}>{isSaving ? 'Salvestan...' : isTextQuestion && !textFeedback ? 'Vasta' : index === count - 1 ? 'Lõpeta' : 'Järgmine'}</button>
          {showStopConfirm ? (
            <StopConfirmPanel titleId='stop-confirm-title' question='Kas katkestad harjutuse? Selle korra tulemust ei salvestata.' continueLabel='Jätka harjutust' confirmLabel='Jah, katkesta' onConfirm={handleStopConfirm} onContinue={() => setShowStopConfirm(false)} />
          ) : (
            // «Lõpeta» on the last question saves; leaving early is «Katkesta».
            <button type='button' className='stop-button' disabled={isSaving} onClick={() => setShowStopConfirm(true)}>Katkesta</button>
          )}
        </footer>
      </section>
    </main>
  );
}

export default function TestPage() {
  return <Suspense fallback={<main className='test-page'><section className='test-shell'><section className='question-card'>Laadin küsimusi...</section></section></main>}><TestPageContent /></Suspense>;
}
