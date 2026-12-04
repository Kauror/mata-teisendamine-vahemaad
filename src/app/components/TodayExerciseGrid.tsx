'use client';

import { useEffect, useState, type ComponentProps } from 'react';
import ChildExerciseGrid from '@/app/components/ChildExerciseGrid';
import { countsForToday } from '@/lib/homeDay';

type Props = ComponentProps<typeof ChildExerciseGrid> & {
  // The Tallinn date the server rendered the counts for.
  renderedOn: string;
};

// The exercise grid with today's "✓ Täna tehtud" counts only while they are
// today's. The first render matches the server's HTML; once mounted, counts
// from a document cached on an earlier day are dropped (audit 4.12 #16).
export default function TodayExerciseGrid({ renderedOn, completedExerciseCounts, ...grid }: Props) {
  const [counts, setCounts] = useState<Record<string, number>>(completedExerciseCounts ?? {});

  useEffect(() => {
    setCounts(countsForToday(completedExerciseCounts ?? {}, renderedOn));
  }, [completedExerciseCounts, renderedOn]);

  return <ChildExerciseGrid {...grid} completedExerciseCounts={counts} />;
}
