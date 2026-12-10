'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  syncNow,
  type CatalogueContract,
  type CompleteAttemptResult,
  type FinalizeRunnerSessionInput
} from '@/lib/offline/api';
import { getOfflineRunnerCapability } from '@/lib/offline/capabilities';
import type { RunnerSessionV3 } from '@/lib/offline/records';
import { contractFromSession, runnerFinalizeContract } from '@/lib/offline/runnerContract';
import { useRunnerAutosave, useRunnerCheckpoint, useVisibleElapsedTimer } from '@/lib/offline/useRunnerLifecycle';
import type { Learner } from '@/lib/shared/types';

// The life cycle every offline exercise runner shares (review 10.12), so a
// runner keeps only its own questions, answers and screens:
//   - load the run named in the URL (?run=), or create it: a fresh seed, the
//     catalogue contract and the runner's capability; a run that was already
//     finished opens its result (/tulemus) instead;
//   - optionally wait for a catalogue in which the exercise is allowed
//     (Nuputamine, right after the parent switches it on);
//   - autosave on every change, checkpoint every 5 s and on leaving, count
//     the visible seconds;
//   - finalize once, with the run's contract, and hand the outcome back.

export type RunnerIdentity = {
  learner: Learner;
  // The runner's capability id; also the session's runnerId.
  runnerId: string;
  exerciseId: string;
  subject: string;
  topic: string;
  category: string;
};

export type NewRun<Question, RunnerState> = {
  questions: Question[];
  runnerState: RunnerState;
  optionOrder?: unknown;
  currentPhase?: string;
};

export type RunnerProgress<Answer, RunnerState> = {
  currentIndex: number;
  currentPhase: string;
  answers: Answer[];
  runnerState: RunnerState;
};

export type RunnerTracking<Answer, RunnerState> = {
  // Written to the device on every change of `saveOn` and at checkpoints.
  progress: RunnerProgress<Answer, RunnerState>;
  saveOn: readonly unknown[];
  // The visible-time clock runs (a question is on screen).
  timing: boolean;
  // Every question is answered: autosave stops and the run is finalized.
  finished: boolean;
};

export type RunnerFinalPayload = Pick<FinalizeRunnerSessionInput, 'score' | 'questionCount' | 'questions'> &
  Partial<Pick<FinalizeRunnerSessionInput, 'difficulty' | 'questionIds'>>;

export type OfflineRunnerConfig<Question, Answer, RunnerState, Feedback> = {
  identity: RunnerIdentity;
  // The exercise is switched on for this child (useExerciseActive === true).
  enabled: boolean;
  // The parent's trial: questions in memory only, nothing saved or sent.
  preview?: boolean;
  // false: wait for start() (a runner with its own start screen); a run
  // already in the URL is still loaded.
  autoStart?: boolean;
  // A sync reason: before creating a run, refresh the catalogue until the
  // exercise is allowed in it (about 15 s, then go on).
  waitForCatalogue?: string;
  newRun: (seed: number) => NewRun<Question, RunnerState>;
  // A saved run was found: set the runner's own state from it.
  restore: (session: RunnerSessionV3<Question, Answer, RunnerState, Feedback>) => void;
  questionId: (question: Question) => string;
  // Where the runner is, given the run's questions (read on every render).
  track: (questions: Question[]) => RunnerTracking<Answer, RunnerState>;
  // Extra conditions on top of the shared ones (default true).
  autosaveWhen?: boolean;
  checkpointWhen?: boolean;
  finalPayload: (questions: Question[]) => RunnerFinalPayload;
  onFinalized: (outcome: CompleteAttemptResult, runId: string) => void;
};

export function useOfflineRunner<Question, Answer, RunnerState, Feedback = null>(config: OfflineRunnerConfig<Question, Answer, RunnerState, Feedback>) {
  const { identity, enabled, preview = false, autoStart = true, waitForCatalogue } = config;
  const { learner, runnerId, exerciseId, subject, topic, category } = identity;

  const [runId, setRunId] = useState<string | null>(null);
  const [seed, setSeed] = useState<number | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [optionOrder, setOptionOrder] = useState<unknown>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [saved, setSaved] = useState(false);
  const [startRequested, setStartRequested] = useState(autoStart);
  const startedAtRef = useRef(new Date().toISOString());
  const contractRef = useRef<CatalogueContract | null>(null);

  // The callbacks are read at the moment they run, so a runner may pass
  // fresh closures on every render.
  const latest = useRef(config);
  latest.current = config;

  // The parent's trial round lives only in this page's memory.
  useEffect(() => {
    if (!preview || sessionReady) return;
    const nextSeed = Date.now();
    const run = latest.current.newRun(nextSeed);
    setSeed(nextSeed);
    setQuestions(run.questions);
    setOptionOrder(run.optionOrder ?? null);
    setSessionReady(true);
  }, [preview, sessionReady]);

  useEffect(() => {
    if (preview || !enabled || sessionReady) return;
    let cancelled = false;
    void (async () => {
      // A runner with a start screen only reopens a run already in the URL.
      const fromUrl = new URL(window.location.href).searchParams.get('run');
      if (!startRequested && !fromUrl) return;
      const id = ensureRunIdInCurrentUrl();
      setRunId(id);
      const existing = await loadRunnerSession<Question, Answer, RunnerState, Feedback>(id);
      if (cancelled) return;
      if (existing) {
        if (existing.runnerId !== runnerId) throw new Error('See salvestatud jooks kuulub teisele harjutusele.');
        startedAtRef.current = existing.startedAt;
        contractRef.current = contractFromSession(existing);
        setSeed(Number(existing.seed));
        setQuestions(existing.questions);
        setOptionOrder(existing.optionOrder ?? null);
        setElapsedSeconds(Math.floor(existing.activeElapsedMs / 1000));
        latest.current.restore(existing);
        setSessionReady(true);
        return;
      }
      if (await getLocalAttempt(id)) {
        window.location.replace(`/tulemus?clientId=${encodeURIComponent(id)}`);
        return;
      }
      if (!startRequested) return;
      if (waitForCatalogue) {
        const match = { exerciseId, subject, topic, category };
        // A sync already running (the app's own start-up pull) makes syncNow
        // return early, so keep asking for a while; give up after about 15 s.
        for (let attempt = 0; attempt < 20 && !await isExercisePermittedOffline(learner, match); attempt += 1) {
          if (attempt > 0) await new Promise((resolve) => window.setTimeout(resolve, 750));
          await syncNow(waitForCatalogue).catch(() => undefined);
          if (cancelled) return;
        }
        if (cancelled) return;
      }
      const nextSeed = Date.now();
      const run = latest.current.newRun(nextSeed);
      const contract = await getCatalogueContract(learner);
      const capability = getOfflineRunnerCapability(runnerId);
      if (!contract || !capability) throw new RunnerNeedsNetworkError('Ühenda seade internetiga, et harjutus ette valmistada.');
      // Returns the stored session when an overlapping start already wrote one
      // for this run id; the screen must show that session, not this one.
      const created = await createRunnerSession<Question, Answer, RunnerState, Feedback>({
        runId: id,
        learner,
        runnerId,
        exerciseId,
        subject,
        topic,
        category,
        seed: nextSeed,
        questions: run.questions,
        ...(run.optionOrder === undefined ? {} : { optionOrder: run.optionOrder }),
        answers: [],
        currentIndex: 0,
        currentPhase: run.currentPhase ?? 'question',
        runnerState: run.runnerState,
        catalogueVersion: contract.catalogueVersion,
        rewardPolicyVersion: contract.rewardPolicyVersion,
        generatorVersion: capability.generatorVersion,
        runnerVersion: capability.runnerVersion,
        rotationVersion: capability.rotationVersion,
        startedAt: new Date().toISOString()
      });
      if (cancelled) return;
      startedAtRef.current = created.startedAt;
      contractRef.current = contract;
      setSeed(Number(created.seed ?? nextSeed));
      setQuestions(created.questions);
      setOptionOrder(created.optionOrder ?? run.optionOrder ?? null);
      setSessionReady(true);
    })().catch((error) => {
      if (!cancelled) setStorageError(runnerStorageFailure(error).message);
    });
    return () => { cancelled = true; };
  }, [category, enabled, exerciseId, learner, preview, runnerId, sessionReady, startRequested, subject, topic, waitForCatalogue]);

  const stored = !preview;
  const tracking = config.track(questions);
  const snapshotRef = useRunnerAutosave<RunnerSessionV3<Question, Answer, RunnerState, Feedback>>({
    ...tracking.progress,
    activeElapsedMs: elapsedSeconds * 1000,
    status: storageError ? 'paused' : 'active'
  }, {
    enabled: stored && sessionReady && !saved && !storageError && !tracking.finished && (config.autosaveWhen ?? true),
    runId,
    setStorageError,
    changes: [runId, saved, sessionReady, storageError, ...tracking.saveOn]
  });

  useVisibleElapsedTimer(sessionReady && !saved && !storageError && tracking.timing, setElapsedSeconds);
  useRunnerCheckpoint<RunnerSessionV3<Question, Answer, RunnerState, Feedback>>({
    enabled: stored && sessionReady && !saved && (config.checkpointWhen ?? true),
    runId,
    snapshotRef,
    setStorageError
  });

  const { finished } = tracking;
  useEffect(() => {
    if (!stored || !sessionReady || !runId || !finished || saved || !enabled) return;
    setSaved(true);
    void (async () => {
      const payload = latest.current.finalPayload(questions);
      const outcome = await finalizeRunnerSession({
        ...runnerFinalizeContract(runnerId, contractRef.current),
        runId,
        seed: seed ?? 0,
        questionIds: payload.questionIds ?? questions.map(latest.current.questionId),
        learner,
        subject,
        topic,
        category,
        exerciseId,
        startedAt: startedAtRef.current,
        elapsedSeconds: Math.max(1, elapsedSeconds),
        ...payload
      });
      latest.current.onFinalized(outcome, runId);
    })().catch((error) => {
      setSaved(false);
      setStorageError(runnerStorageFailure(error).message);
    });
  }, [category, elapsedSeconds, enabled, exerciseId, finished, learner, questions, runId, runnerId, saved, seed, sessionReady, stored, subject, topic]);

  // A runner with its own start screen creates the run here.
  const start = useCallback(() => setStartRequested(true), []);
  // A new round in the same page (the parent's trial).
  const restart = useCallback(() => setSessionReady(false), []);

  return {
    runId,
    seed,
    questions,
    optionOrder,
    sessionReady,
    storageError,
    setStorageError,
    elapsedSeconds,
    setElapsedSeconds,
    // The run is being (or was) finalized.
    saved,
    startedAt: () => startedAtRef.current,
    start,
    restart
  };
}

// Where a finished run's result is shown: the server's history page once
// the attempt is synced (when the runner wants that), else the shared
// result screen that reads the device. A client-side move: a full page load
// would cut off the upload just started.
export function resultHref(outcome: CompleteAttemptResult, preferHistory = false) {
  if (preferHistory && outcome.serverAttemptId) return `/history/${outcome.serverAttemptId}`;
  return `/tulemus?clientId=${encodeURIComponent(outcome.clientAttemptId)}`;
}
