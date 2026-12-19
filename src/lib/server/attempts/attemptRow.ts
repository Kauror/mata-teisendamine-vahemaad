import { stmt } from '@/lib/db';
import { recordDailyLeaderboard } from '@/lib/leaderboard';
import { ensureCurrentRewardPolicy, REWARD_ENGINE_VERSION } from '@/lib/server/rewards/policy';
import { applyRewardProjectionV2 } from '@/lib/server/rewards/projection';
import { scheduleContentRunwayCheck } from '@/lib/server/contentRunwayHook';
import type { Learner } from '@/lib/tasks';

// The one INSERT INTO attempts for protocol-v2 rows (audit 4.12 P3). Every
// writer — the offline sync, the words test, the kontrolltöö, the textbook test
// and Kordamine — names its values here; a value left out is stored as NULL,
// which is what the column holds when an INSERT does not list it.
export type AttemptRowValues = {
  createdAt: string;
  category: string;
  difficulty: string;
  questionCount: number;
  score: number;
  elapsedSeconds: number;
  questionsJson: string;
  learner: string;
  subject: string | null;
  topic: string | null;
  exerciseId: string | null;
  clientAttemptId: string | null;
  deviceId?: string | null;
  startedAt?: string | null;
  completedAt: string;
  rawDeviceCompletedAt: string | null;
  syncedAt: string;
  catalogueVersion?: string | null;
  clientTimeZone?: string | null;
  clientUtcOffsetMinutes?: number | null;
  clientCorrectedCompletedAt: string | null;
  effectiveCompletedAt: string | null;
  completionDate: string | null;
  clockStatus: string;
  clockSkewMs: number | null;
  rewardPolicyVersion: string | null;
  rewardEngineVersion: number;
  generatorVersion?: string | null;
  runnerId: string | null;
  runnerVersion?: string | null;
  rotationVersion?: number | null;
  runnerSeed?: string | null;
  questionIdsJson?: string | null;
  rewardSettlementStatus: 'eligible' | 'needs_review' | 'withheld';
  reviewReasonCode?: string | null;
  attemptFingerprint?: string | null;
};

export function insertAttemptRow(values: AttemptRowValues): number {
  const result = stmt(`
    INSERT INTO attempts (
      createdAt, category, difficulty, questionCount, score, elapsedSeconds, questions,
      learner, subject, topic, exerciseId,
      clientAttemptId, deviceId, startedAt, completedAt, rawDeviceCompletedAt, syncedAt,
      catalogueVersion, clientTimeZone, clientUtcOffsetMinutes,
      clientCorrectedCompletedAt, effectiveCompletedAt, completionDate, clockStatus, clockSkewMs,
      rewardPolicyVersion, rewardEngineVersion, generatorVersion, runnerId, runnerVersion,
      rotationVersion, runnerSeed, questionIdsJson, protocolVersion, rewardSettlementStatus, reviewReasonCode, attemptFingerprint
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 2, ?, ?, ?)
  `).run(
    values.createdAt, values.category, values.difficulty, values.questionCount, values.score, values.elapsedSeconds, values.questionsJson,
    values.learner, values.subject, values.topic, values.exerciseId,
    values.clientAttemptId, values.deviceId ?? null, values.startedAt ?? null, values.completedAt, values.rawDeviceCompletedAt, values.syncedAt,
    values.catalogueVersion ?? null, values.clientTimeZone ?? null, values.clientUtcOffsetMinutes ?? null,
    values.clientCorrectedCompletedAt, values.effectiveCompletedAt, values.completionDate, values.clockStatus, values.clockSkewMs,
    values.rewardPolicyVersion, values.rewardEngineVersion, values.generatorVersion ?? null, values.runnerId, values.runnerVersion ?? null,
    values.rotationVersion ?? null, values.runnerSeed ?? null, values.questionIdsJson ?? null,
    values.rewardSettlementStatus, values.reviewReasonCode ?? null, values.attemptFingerprint ?? null
  );
  scheduleContentRunwayCheck(values.learner);
  return Number(result.lastInsertRowid);
}

// A server-timed completion (words test, kontrolltöö, textbook test,
// Kordamine): the server decides when it was done, so the device clock fields
// are not used, the clock is 'ok' with no skew, and the current reward policy
// applies. completedAt defaults to createdAt; the kontrolltöö dates its row by
// the child's hand-in time instead.
export type ServerAttemptInput = {
  learner: Learner;
  createdAt: string;
  completedAt?: string;
  completionDate: string;
  category: string;
  subject: string;
  topic: string;
  exerciseId: string | null;
  clientAttemptId: string;
  questionCount: number;
  score: number;
  elapsedSeconds: number;
  questionsJson: string;
  startedAt?: string | null;
  generatorVersion?: string | null;
  runnerId: string;
  runnerVersion?: string | null;
  rotationVersion?: number | null;
  runnerSeed?: string | null;
  questionIdsJson?: string | null;
  // false: the attempt is kept but held for the parent (not_permitted).
  permitted?: boolean;
};

export function insertServerAttempt(input: ServerAttemptInput): number {
  const policy = ensureCurrentRewardPolicy();
  const completedAt = input.completedAt ?? input.createdAt;
  const permitted = input.permitted ?? true;
  return insertAttemptRow({
    createdAt: input.createdAt,
    category: input.category,
    difficulty: 'Tavaline',
    questionCount: input.questionCount,
    score: input.score,
    elapsedSeconds: input.elapsedSeconds,
    questionsJson: input.questionsJson,
    learner: input.learner,
    subject: input.subject,
    topic: input.topic,
    exerciseId: input.exerciseId,
    clientAttemptId: input.clientAttemptId,
    startedAt: input.startedAt,
    completedAt,
    rawDeviceCompletedAt: completedAt,
    syncedAt: input.createdAt,
    clientCorrectedCompletedAt: completedAt,
    effectiveCompletedAt: completedAt,
    completionDate: input.completionDate,
    clockStatus: 'ok',
    clockSkewMs: 0,
    rewardPolicyVersion: policy.version,
    rewardEngineVersion: REWARD_ENGINE_VERSION,
    generatorVersion: input.generatorVersion,
    runnerId: input.runnerId,
    runnerVersion: input.runnerVersion,
    rotationVersion: input.rotationVersion,
    runnerSeed: input.runnerSeed,
    questionIdsJson: input.questionIdsJson,
    rewardSettlementStatus: permitted ? 'eligible' : 'withheld',
    reviewReasonCode: permitted ? null : 'not_permitted'
  });
}

// Settles an eligible attempt through the canonical v2 projection and refreshes
// its day's leaderboard. Must run inside the caller's transaction.
export function settleServerAttempt(learner: Learner, attemptId: number, completionDate: string) {
  applyRewardProjectionV2(learner, attemptId);
  recordDailyLeaderboard(completionDate);
}

// Insert and, when permitted, settle at once: the usual server-timed flow.
export function insertServerSettledAttempt(input: ServerAttemptInput): number {
  const attemptId = insertServerAttempt(input);
  if (input.permitted ?? true) settleServerAttempt(input.learner, attemptId, input.completionDate);
  return attemptId;
}
