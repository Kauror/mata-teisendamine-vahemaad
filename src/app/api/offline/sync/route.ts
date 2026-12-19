import { NextRequest, NextResponse } from 'next/server';
import { logServerError } from '@/lib/server/errorLog';
import { runSyncPullV2, runSyncPushV2 } from '@/lib/offline/server/syncService';
import { isLearner, type OfflineSyncPullRequestV2, type OfflineSyncPushRequestV2, type OfflineSyncPushResponseV2 } from '@/lib/shared/types';
import { parseOfflineSyncRequest, PublicRequestError, readJsonBody } from '@/lib/server/http/requestValidation';
import { runSyncRouteFaultInjector } from './faultInjection';
import { PEEK_READ_ONLY_ACTION_MESSAGE, PEEK_READ_ONLY_CODE } from '@/lib/peekMode';
import { isPeekingRequest } from '@/lib/server/peekRequest';
import { deviceDecision } from '@/lib/server/deviceAccess';
import type { ChildLearner } from '@/lib/auth/deviceBinding';
import { getDb } from '@/lib/server/lazyDb';

type RefusedLearners = Map<ChildLearner, { code: string; message: string }>;
type PushRecord = { learner?: unknown; clientAttemptId?: unknown; clientActionId?: unknown };

const learnerOf = (record: unknown) => (record as PushRecord | null)?.learner;

// A device bound to one child cannot push records for the other (B4). Only
// those records are refused, each with its own 'rejected' result, and the rest
// of the batch is settled as usual. Refusing the whole batch used to stop the
// phone's sync for good: a single record for the other child (made offline on
// a cached page of the other child) came back 403 on every push, and the
// child was asked for the family PIN, which could never fix it.
async function pushAllowedRecords(req: NextRequest, body: OfflineSyncPushRequestV2): Promise<OfflineSyncPushResponseV2> {
  const refused: RefusedLearners = new Map();
  for (const learner of pushLearners(body)) {
    const decision = await deviceDecision(req, learner);
    if (!decision.ok) refused.set(learner, { code: decision.code, message: decision.message });
  }
  if (refused.size === 0) return runSyncPushV2(body);

  const pending = body.pending as unknown as Record<string, unknown[] | undefined>;
  const allowed: Record<string, unknown[]> = {};
  const denied: Record<string, unknown[]> = {};
  for (const key of ['attempts', 'taskActions', 'remediationActions']) {
    if (!Array.isArray(pending?.[key])) continue;
    allowed[key] = pending[key]!.filter((record) => !refused.has(learnerOf(record) as ChildLearner));
    denied[key] = pending[key]!.filter((record) => refused.has(learnerOf(record) as ChildLearner));
  }
  const response = runSyncPushV2({ ...body, pending: { ...body.pending, ...allowed } as OfflineSyncPushRequestV2['pending'] });
  const reason = (record: unknown) => refused.get(learnerOf(record) as ChildLearner)!;
  const idOf = (record: unknown, key: 'clientAttemptId' | 'clientActionId') => String((record as PushRecord | null)?.[key] ?? '');
  return {
    ...response,
    attemptResults: [
      ...response.attemptResults,
      ...(denied.attempts ?? []).map((record) => ({ clientAttemptId: idOf(record, 'clientAttemptId'), status: 'rejected' as const, reasonCode: reason(record).code, message: reason(record).message }))
    ],
    taskActionResults: [
      ...response.taskActionResults,
      ...(denied.taskActions ?? []).map((record) => ({ clientActionId: idOf(record, 'clientActionId'), status: 'rejected' as const, reasonCode: reason(record).code, message: reason(record).message }))
    ],
    remediationActionResults: [
      ...response.remediationActionResults,
      ...(denied.remediationActions ?? []).map((record) => ({ clientActionId: idOf(record, 'clientActionId'), status: 'rejected' as const, reasonCode: reason(record).code, message: reason(record).message }))
    ]
  };
}

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// The learners a push would write for, as the records claim them.
function pushLearners(body: OfflineSyncPushRequestV2): ChildLearner[] {
  const pending = body.pending as unknown as Record<string, unknown>;
  const learners = new Set<ChildLearner>();
  for (const key of ['attempts', 'taskActions', 'remediationActions']) {
    const records = Array.isArray(pending?.[key]) ? pending[key] as unknown[] : [];
    for (const record of records) {
      const learner = (record as { learner?: unknown } | null)?.learner;
      if (isLearner(learner)) learners.add(learner);
    }
  }
  return [...learners];
}

// Unified push-before-pull sync. Untrusted client input: validated, batch-limited,
// idempotent per clientAttemptId. Behind the app-access middleware. deviceId and
// learner are identification only — never authorisation.
export async function POST(req: NextRequest) {
  await getDb();
  try {
    const body = parseOfflineSyncRequest(await readJsonBody(req));
    runSyncRouteFaultInjector();
    if (body.phase === 'push') {
      // Peek mode is read-only: a signed-in parent (not "Vaata nagu laps")
      // may pull, but never push attempts or task actions for a child (C3b).
      if (await isPeekingRequest(req)) {
        return NextResponse.json({ code: PEEK_READ_ONLY_CODE, message: PEEK_READ_ONLY_ACTION_MESSAGE }, { status: 403 });
      }
    }
    const response = body.phase === 'push'
      ? await pushAllowedRecords(req, body as OfflineSyncPushRequestV2)
      : runSyncPullV2(body as OfflineSyncPullRequestV2);
    return NextResponse.json(response, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof PublicRequestError) {
      return NextResponse.json({ code: error.code, message: error.message, issues: error.issues }, { status: error.status });
    }
    console.error('offline sync failed', error);
    void logServerError('Offline sync', error);
    return NextResponse.json(
      { code: 'internal_error', message: 'Sync is temporarily unavailable.' },
      { status: 500 }
    );
  }
}
