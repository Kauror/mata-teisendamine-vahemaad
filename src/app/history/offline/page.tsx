'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { getConfirmedAttempt } from '@/lib/offline/api';
import type { ServerAttempt } from '@/lib/shared/types';
import { reviewContext } from '@/lib/reviewAnswers';
import { SavedQuestionReview, type SavedReviewQuestion } from '@/app/components/AnswerReview';

function OfflineHistoryDetailContent() {
  const params = useSearchParams();
  const id = Number(params.get('id'));
  const [attempt, setAttempt] = useState<ServerAttempt | null | undefined>(undefined);

  useEffect(() => {
    if (!Number.isSafeInteger(id) || id < 1) { setAttempt(null); return; }
    void getConfirmedAttempt(id).then((row) => setAttempt(row ?? null)).catch(() => setAttempt(null));
  }, [id]);

  if (attempt === undefined) return <main className='container'><section className='question-card'>Laadin salvestatud tulemust…</section></main>;
  if (!attempt) return <main className='container'><section className='question-card'><h1>Tulemust ei leitud</h1><p>See kinnitatud tulemus ei ole selles seadmes salvestatud.</p><Link href='/history'>Ajalugu</Link></section></main>;

  const questions = Array.isArray(attempt.questions) ? attempt.questions as SavedReviewQuestion[] : [];
  const ctx = reviewContext(attempt);
  return (
    <main className='result-page'>
      <section className='result-shell'>
        <section className='result-summary-card'>
          <h1>Salvestatud tulemus</h1>
          <p className='result-score'>{attempt.score} / {attempt.questionCount} õiget</p>
          <p>See detail on saadaval ka võrguühenduseta.</p>
        </section>
        <section className='result-list'>
          {questions.map((question, index) => (
            <SavedQuestionReview key={question.id ?? index} question={question} index={index} ctx={ctx} />
          ))}
          {questions.length === 0 && <p>Küsimuste detail puudub selles vanemas salvestuses.</p>}
        </section>
        <Link className='practice-back-button result-history-back-link' href='/history'>Ajalugu</Link>
      </section>
    </main>
  );
}

export default function OfflineHistoryDetailPage() {
  return <Suspense fallback={<main className='container'><section className='question-card'>Laadin salvestatud tulemust…</section></main>}><OfflineHistoryDetailContent /></Suspense>;
}
