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
import { LEGACY_REWARD_POLICY_VERSION, type Learner } from '@/lib/shared/types';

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
  // null: the open practice page (no child). Its runs have no catalogue.
  learner: Learner | null;
  // The runner's capability id; also the session's runnerId.
  runnerId: string;
  // null when newRun resolves it from the catalogue (the maths page).
  exerciseId: string | null;
  subject: string | null;
  topic: string;
  category: string;
};

export type NewRun<Question, RunnerState> = {
  questions: Question[];
  // The catalogue exercise this run belongs to, when the page resolves it
  // per run; otherwise identity.exerciseId.
  exerciseId?: string | null;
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
  // false: wait for start() (a runner with its own start screen), or no new
  // run at all (an exercise that is switched off); a run already in the URL
  // is still loaded. Read on every render (default true).
  autoStart?: boolean;
  // The seed of a new run; default: the time it starts. The science and
  // maths pages take it from their address.
  seed?: number;
  // A sync reason: before creating a run, refresh the catalogue until the
  // exercise is allowed in it (about 15 s, then go on).
  waitForCatalogue?: string;
  // The message when the device has no catalogue to start a run from.
  networkMessage?: string;
  // Builds a new run's questions, after the catalogue contract was read
  // (null for a run with no learner). May load its question bank first.
  newRun: (seed: number, contract: CatalogueContract | null) => NewRun<Question, RunnerState> | Promise<NewRun<Question, RunnerState>>;
  // A saved run was found: set the runner's own state from it.
  restore: (session: RunnerSessionV3<Question, Answer, RunnerState, Feedback>) => void;
  // A run was created (after start() for a runner with a start screen): set
  // the runner's own state for its first question. The session may be one an
  // overlapping start already stored for this run id.
  onCreated?: (session: RunnerSessionV3<Question, Answer, RunnerState, Feedback>) => void;
  questionId: (question: Question) => string;
  // Where the runner is, given the run's questions (read on every render).
  track: (questions: Question[]) => RunnerTracking<Answer, RunnerState>;
  // Extra conditions on top of the shared ones (default true).
  autosaveWhen?: boolean;
  checkpointWhen?: boolean;
  // The run's seconds sent with the result are at least this (default 1).
  minimumSeconds?: number;
  // Finalize with the generator version the run was created with, not the
  // build's current one (the maths page: its server re-generates the run).
  keepRunGeneratorVersion?: boolean;
  // Called once, when the finished run is finalized. null: the run is not an
  // attempt (the runner moves on by itself) and nothing is saved.
  finalPayload: (questions: Question[]) => RunnerFinalPayload | null;
  onFinalized: (outcome: CompleteAttemptResult, runId: string) => void;
};

export function useOfflineRunner<Question, Answer, RunnerState, Feedback = null>(config: OfflineRunnerConfig<Question, Answer, RunnerState, Feedback>) {
  const { identity, enabled, preview = false, autoStart = true, waitForCatalogue, seed: fixedSeed } = config;
  const { learner, runnerId, exerciseId, subject, topic, category } = identity;

  const [runId, setRunId] = useState<string | null>(null);
  const [seed, setSeed] = useState<number | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [optionOrder, setOptionOrder] = useState<unknown>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [saved, setSaved] = useState(false);
  const [startClicked, setStartClicked] = useState(false);
  const startRequested = autoStart || startClicked;
  // No run is open and none is being created: a start screen may show.
  const [idle, setIdle] = useState(false);
  const startedAtRef = useRef(new Date().toISOString());
  const contractRef = useRef<CatalogueContract | null>(null);
  // The session's own exercise id and generator version, used to finalize.
  const runExerciseIdRef = useRef<string | null>(exerciseId);
  const runGeneratorVersionRef = useRef<string | null>(null);

  // The callbacks are read at the moment they run, so a runner may pass
  // fresh closures on every render.
  const latest = useRef(config);
  latest.current = config;

  // The parent's trial round lives only in this page's memory.
  useEffect(() => {
    if (!preview || sessionReady) return;
    let cancelled = false;
    const nextSeed = fixedSeed ?? Date.now();
    void Promise.resolve(latest.current.newRun(nextSeed, null)).then((run) => {
      if (cancelled) return;
      setSeed(nextSeed);
      setQuestions(run.questions);
      setOptionOrder(run.optionOrder ?? null);
      setSessionReady(true);
    });
    return () => { cancelled = true; };
  }, [fixedSeed, preview, sessionReady]);

  useEffect(() => {
    if (preview || !enabled || sessionReady) return;
    let cancelled = false;
    void (async () => {
      // A runner with a start screen only reopens a run already in the URL.
      const fromUrl = new URL(window.location.href).searchParams.get('run');
      if (!startRequested && !fromUrl) {
        setIdle(true);
        return;
      }
      const id = ensureRunIdInCurrentUrl();
      setRunId(id);
      const existing = await loadRunnerSession<Question, Answer, RunnerState, Feedback>(id);
      if (cancelled) return;
      if (existing) {
        if (existing.runnerId !== runnerId) throw new Error('See salvestatud jooks kuulub teisele harjutusele.');
        startedAtRef.current = existing.startedAt;
        contractRef.current = contractFromSession(existing);
        runExerciseIdRef.current = existing.exerciseId;
        runGeneratorVersionRef.current = existing.generatorVersion;
        setSeed(Number(existing.seed));
        setQuestions(existing.questions);
        setOptionOrder(existing.optionOrder ?? null);
        setElapsedSeconds(Math.floor(existing.activeElapsedMs / 1000));
        latest.current.restore(existing);
        setIdle(false);
        setSessionReady(true);
        return;
      }
      if (await getLocalAttempt(id)) {
        window.location.replace(`/tulemus?clientId=${encodeURIComponent(id)}`);
        return;
      }
      if (!startRequested) {
        setIdle(true);
        return;
      }
      if (waitForCatalogue && learner) {
        const match = { exerciseId, subject: subject ?? '', topic, category };
        // A sync already running (the app's own start-up pull) makes syncNow
        // return early, so keep asking for a while; give up after about 15 s.
        for (let attempt = 0; attempt < 20 && !await isExercisePermittedOffline(learner, match); attempt += 1) {
          if (attempt > 0) await new Promise((resolve) => window.setTimeout(resolve, 750));
          await syncNow(waitForCatalogue).catch(() => undefined);
          if (cancelled) return;
        }
        if (cancelled) return;
      }
      const networkMessage = latest.current.networkMessage ?? 'Ühenda seade internetiga, et harjutus ette valmistada.';
      const contract = learner ? await getCatalogueContract(learner) : null;
      if (learner && !contract) throw new RunnerNeedsNetworkError(networkMessage);
      const nextSeed = fixedSeed ?? Date.now();
      const run = await latest.current.newRun(nextSeed, contract);
      if (cancelled) return;
      const capability = getOfflineRunnerCapability(runnerId);
      if (!capability) throw new RunnerNeedsNetworkError(networkMessage);
      const runExerciseId = run.exerciseId === undefined ? exerciseId : run.exerciseId;
      // Returns the stored session when an overlapping start already wrote one
      // for this run id; the screen must show that session, not this one.
      const created = await createRunnerSession<Question, Answer, RunnerState, Feedback>({
        runId: id,
        learner,
        runnerId,
        exerciseId: runExerciseId,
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
        catalogueVersion: contract?.catalogueVersion ?? null,
        rewardPolicyVersion: contract?.rewardPolicyVersion ?? LEGACY_REWARD_POLICY_VERSION,
        generatorVersion: capability.generatorVersion,
        runnerVersion: capability.runnerVersion,
        rotationVersion: capability.rotationVersion,
        startedAt: new Date().toISOString()
      });
      if (cancelled) return;
      startedAtRef.current = created.startedAt;
      contractRef.current = contract;
      runExerciseIdRef.current = created.exerciseId;
      runGeneratorVersionRef.current = created.generatorVersion;
      setSeed(Number(created.seed ?? nextSeed));
      setQuestions(created.questions);
      setOptionOrder(created.optionOrder ?? run.optionOrder ?? null);
      latest.current.onCreated?.(created);
      setIdle(false);
      setSessionReady(true);
    })().catch((error) => {
      if (!cancelled) setStorageError(runnerStorageFailure(error).message);
    });
    return () => { cancelled = true; };
  }, [category, enabled, exerciseId, fixedSeed, learner, preview, runnerId, sessionReady, startRequested, subject, topic, waitForCatalogue]);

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
    // A failed save stops on the paused screen; it is not retried in a loop.
    if (!stored || !sessionReady || !runId || !finished || saved || !enabled || storageError) return;
    setSaved(true);
    const payload = latest.current.finalPayload(questions);
    if (!payload) return;
    void (async () => {
      const outcome = await finalizeRunnerSession({
        ...runnerFinalizeContract(runnerId, contractRef.current, latest.current.keepRunGeneratorVersion ? runGeneratorVersionRef.current : undefined),
        runId,
        seed: seed ?? 0,
        questionIds: payload.questionIds ?? questions.map(latest.current.questionId),
        learner,
        subject,
        topic,
        category,
        exerciseId: runExerciseIdRef.current,
        startedAt: startedAtRef.current,
        elapsedSeconds: Math.max(latest.current.minimumSeconds ?? 1, elapsedSeconds),
        ...payload
      });
      latest.current.onFinalized(outcome, runId);
    })().catch((error) => {
      setSaved(false);
      setStorageError(runnerStorageFailure(error).message);
    });
  }, [category, elapsedSeconds, enabled, finished, learner, questions, runId, runnerId, saved, seed, sessionReady, storageError, stored, subject, topic]);

  // A runner with its own start screen creates the run here.
  const start = useCallback(() => setStartClicked(true), []);
  // A new round in the same page (the parent's trial).
  const restart = useCallback(() => setSessionReady(false), []);

  return {
    runId,
    seed,
    questions,
    optionOrder,
    sessionReady,
    idle,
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
