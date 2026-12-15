'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ChildExerciseCard } from '@/lib/childExerciseCards';
import { questionWord } from '@/lib/history';
import type { Learner } from '@/lib/shared/types';
import { getTodaysExercisesOffline } from '@/lib/offline/api';
import { useOffline } from '@/app/components/offline/OfflineProvider';
import { todayDateString } from '@/lib/appDate';
import { prefersStoredCatalogue } from '@/lib/exerciseGridSource';
import { KORRUTUSMANG_EXERCISE_ID } from '@/lib/korrutusmang/exercise';
import KorrutusmangLaunch from '@/app/components/korrutusmang/KorrutusmangLaunch';
import NuputamineLaunch from '@/app/components/logic/NuputamineLaunch';
import { logicExerciseId } from '@/lib/logic/puzzles';

// Exercises that only work with a connection (their sessions live on the
// server). Offline, their cards say so instead of opening a dead end.
const ONLINE_ONLY_ROUTES = ['/kiur/inglise-keel', '/kiur/loodusopetus/opik', '/kiur/kordamine', '/kirsi/kordamine', '/kiur/korrutusmang', '/kirsi/korrutusmang'];
const needsNetwork = (href: string) => ONLINE_ONLY_ROUTES.some((route) => href === route || href.startsWith(`${route}/`));

// Renders the child's exercise cards. Server-rendered props are the initial view
// and, online on the day they were rendered, the final one. Offline, or when the
// document is a cached shell from another Tallinn day, the client recomputes
// today's cards from the cached catalogue so the deterministic rotation is still
// right (see exerciseGridSource.ts).
export default function ChildExerciseGrid({
  learner,
  renderedDate,
  initialExercises,
  remediationHref,
  remediationCount,
  remediationReviewCount,
  loodusopetusHref,
  completedExerciseIds,
  completedExerciseCounts
}: {
  learner: Learner;
  // The Tallinn day the server rendered initialExercises for.
  renderedDate?: string;
  initialExercises: ChildExerciseCard[];
  remediationHref?: string;
  remediationCount?: number;
  remediationReviewCount?: number;
  // The Loodusõpetus page (the textbook course), once a unit is published for
  // this child. Always shown, outside the daily exercise rotation.
  loodusopetusHref?: string;
  // Kept so an older caller still marks cards done; one id means one attempt.
  completedExerciseIds?: string[];
  completedExerciseCounts?: Record<string, number>;
}) {
  const [exercises, setExercises] = useState<ChildExerciseCard[]>(initialExercises);
  const { online } = useOffline();
  const offlineNote = (href: string) => (!online && needsNetwork(href) ? <small className='child-exercise-offline'>Vajab internetti</small> : null);
  const doneCounts: Record<string, number> = completedExerciseCounts
    ?? Object.fromEntries((completedExerciseIds ?? []).map((id) => [id, 1]));

  useEffect(() => {
    if (!prefersStoredCatalogue({ online, renderedDate, today: todayDateString() })) {
      setExercises(initialExercises);
      return;
    }
    let cancelled = false;
    void getTodaysExercisesOffline(learner).then((result) => {
      if (cancelled || !result || result.cards.length === 0) return;
      setExercises(result.cards);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [initialExercises, learner, online, renderedDate]);

  return (
    <section className='child-exercise-section' aria-labelledby={`${learner}-exercise-title`}>
      <h2 id={`${learner}-exercise-title`}>Harjutused</h2>
      <div className='child-exercise-grid'>
        {loodusopetusHref ? (
          <Link className='child-exercise-card' data-accent='teal' href={loodusopetusHref}>
            <span className='child-exercise-icon' aria-hidden>🔬</span>
            <span className='child-exercise-copy'>
              <strong>Loodusõpetus</strong>
              <small>Õpiku õppetükid: loe, harjuta ja tee test.</small>
              {offlineNote(loodusopetusHref)}
            </span>
          </Link>
        ) : null}
        {exercises.map((exercise) => exercise.id === KORRUTUSMANG_EXERCISE_ID ? (
          <KorrutusmangLaunch key={exercise.id} href={exercise.route} doneToday={doneCounts[exercise.id] ?? 0} offlineNote={offlineNote(exercise.route)} />
        ) : exercise.id === logicExerciseId(learner) ? (
          <NuputamineLaunch key={exercise.id} href={exercise.route} doneToday={doneCounts[exercise.id] ?? 0} offlineNote={offlineNote(exercise.route)} />
        ) : (
          <Link key={exercise.id} className='child-exercise-card' data-accent={exercise.accent} href={exercise.route}>
            {doneCounts[exercise.id] ? (
              <span
                className='done-today-marker'
                aria-label={doneCounts[exercise.id] === 1 ? 'Täna tehtud 1 kord' : `Täna tehtud ${doneCounts[exercise.id]} korda`}
              >
                <span aria-hidden>✓</span>
                {doneCounts[exercise.id] > 1 ? <span aria-hidden>{doneCounts[exercise.id]}×</span> : null}
              </span>
            ) : null}
            <span className='child-exercise-icon' aria-hidden>{exercise.emoji}</span>
            <span className='child-exercise-copy'>
              <strong>{exercise.title}</strong>
              {exercise.description ? <small>{exercise.description}</small> : null}
              {offlineNote(exercise.route)}
            </span>
          </Link>
        ))}

        {remediationHref ? (
          <Link className='child-exercise-card' data-accent='green' href={remediationHref}>
            {/* The pool can hold more than one session's worth: a round is always
                REMEDIATION_QUESTION_COUNT questions, this counts everything due today. */}
            {remediationCount ? <span className='exercise-count-marker' aria-label={`${remediationCount} ${questionWord(remediationCount)} ootab kordamist`}>{remediationCount}</span> : null}
            <span className='child-exercise-icon' aria-hidden>↻</span>
            <span className='child-exercise-copy'>
              <strong>Kordamine</strong>
              <small>{remediationReviewCount
                ? 'Kordamise päev: tuleta meelde, mida varem õigesti vastasid.'
                : 'Harjuta uuesti neid ülesandeid, mis vajavad veel tähelepanu.'}</small>
              {offlineNote(remediationHref)}
            </span>
          </Link>
        ) : null}
      </div>
      {exercises.length === 0 && !remediationHref && !loodusopetusHref ? <p className='recent-empty'>Praegu ei ole ühtegi harjutust avatud.</p> : null}
    </section>
  );
}
