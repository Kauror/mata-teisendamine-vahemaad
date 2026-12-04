'use client';

import Link from 'next/link';
import ResultFilter from '@/app/components/ResultFilter';
import { useEffect, useState } from 'react';
import Celebration from '@/app/components/Celebration';
import { useOffline } from '@/app/components/offline/OfflineProvider';
import { getConfirmedAttemptByClientId, getLocalAttempt } from '@/lib/offline/api';
import type { LocalAttempt } from '@/lib/offline/records';
import type { ServerAttempt } from '@/lib/shared/types';
import { HELD_REWARD_MESSAGE, rewardStatusMessage } from '@/lib/history';
import { reviewContext } from '@/lib/reviewAnswers';
import { SavedQuestionReview, type SavedReviewQuestion } from '@/app/components/AnswerReview';

type ResultRecord =
  | { kind: 'local'; row: LocalAttempt }
  | { kind: 'confirmed'; row: ServerAttempt }
  | null;

export default function LocalResultContent({ clientId }: { clientId: string | null }) {
  const { pendingCount, online } = useOffline();
  const [result, setResult] = useState<ResultRecord | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    if (!clientId) {
      setResult(null);
      return () => { cancelled = true; };
    }
    void Promise.all([getLocalAttempt(clientId), getConfirmedAttemptByClientId(clientId)])
      .then(([local, confirmed]) => {
        if (!cancelled) setResult(local ? { kind: 'local', row: local } : confirmed ? { kind: 'confirmed', row: confirmed } : null);
      })
      .catch(() => { if (!cancelled) setResult(null); });
    return () => { cancelled = true; };
  }, [clientId, pendingCount]);

  if (result === undefined) return <main className='container'><section className='question-card'>Laadin tulemust…</section></main>;
  if (result === null) {
    return (
      <main className='container' style={{ display: 'grid', gap: 16, placeItems: 'center', minHeight: '50vh', textAlign: 'center' }}>
        <h1>Tulemust ei leitud</h1>
        <p>See tulemus ei ole selles seadmes salvestatud.</p>
        <Link href='/history' className='dashboard-history-link'>Ava ajalugu</Link>
      </main>
    );
  }

  const attempt = result.row;
  const percent = attempt.questionCount > 0 ? Math.round((attempt.score / attempt.questionCount) * 100) : 0;
  const backHref = attempt.learner === 'kirsi' ? '/kirsi' : attempt.learner === 'kiur' ? '/kiur' : '/';
  const local = result.kind === 'local' ? result.row : null;
  const status = result.kind === 'confirmed'
    ? 'Salvestatud'
    : local?.status === 'pending' || local?.status === 'syncing'
      ? 'Ootab sünkroonimist'
      : local?.status === 'needs_review'
        ? 'Vajab ülevaatamist'
        : local?.status === 'rejected'
          ? 'Tagasi lükatud'
          : 'Salvestatud';
  // The stars are held pending parent approval when the confirmed server row is
  // withheld/needs_review, or the local attempt was flagged for review (RTM3-H02).
  const rewardNote = result.kind === 'confirmed'
    ? rewardStatusMessage(result.row.rewardSettlementStatus)
    : local?.status === 'needs_review' ? HELD_REWARD_MESSAGE : null;

  const questions = Array.isArray(attempt.questions) ? attempt.questions as SavedReviewQuestion[] : [];
  const ctx = reviewContext(attempt);
  const isPerfect = attempt.questionCount > 0 && attempt.score === attempt.questionCount;

  return (
    <main className='container' style={{ display: 'grid', gap: 16 }}>
      {/* Every question right — the only score that gets the cannon. */}
      {isPerfect ? <Celebration /> : null}
      <section className='question-card' style={{ display: 'grid', gap: 12, textAlign: 'center' }}>
        <div style={{ fontSize: 44 }} aria-hidden>{percent >= 50 ? '🎉' : '💪'}</div>
        <h1>Harjutus tehtud!</h1>
        <p style={{ fontSize: 22, fontWeight: 900 }}>{attempt.score} / {attempt.questionCount} õiget</p>
        <div className='offline-stale-chip' style={{ justifySelf: 'center' }}>{status}</div>
        {rewardNote && <p className='result-held-notice' role='status'>{rewardNote}</p>}
        {result.kind === 'local' && !online && !rewardNote && <p style={{ color: '#64748b', fontSize: 13 }}>Tähed liidetakse kontole, kui internet naaseb.</p>}
      </section>
      {questions.length > 0 && (
        <ResultFilter wrongCount={questions.filter((question) => !question.isCorrect).length} total={questions.length}>
          {questions.map((question, index) => (
            <SavedQuestionReview key={question.id ?? index} question={question} index={index} ctx={ctx} />
          ))}
        </ResultFilter>
      )}
      <div className='dashboard-footer-links'>
        <Link href={backHref} className='dashboard-history-link'>Tagasi</Link>
        {result.kind === 'confirmed'
          ? <Link href={`/history/offline?id=${result.row.id}`} className='dashboard-history-link'>Vaata kinnitatud tulemust</Link>
          : <Link href='/history' className='dashboard-history-link'>Ajalugu</Link>}
      </div>
    </main>
  );
}
