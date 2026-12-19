'use client';

import { useEffect, useState } from 'react';
import { formatStars } from '@/lib/formatStars';
import { exerciseWord } from '@/lib/history';
import type { TeamGoalView } from '@/lib/teamGoal';

// The sibling team goal (KO, 19.12): one shared bar, Kiur's part blue and
// Kirsi's pink, filling towards the week's target. In a school-holiday week the
// card is also the holiday banner: its title is the break's name.

export function teamGoalStatus(goal: TeamGoalView): string {
  if (goal.reached) return `Tehtud! Mõlemale +${formatStars(goal.rewardStars)} ⭐`;
  const left = Math.max(goal.target - goal.total, 0);
  const behind = (['kiur', 'kirsi'] as const).filter((learner) => goal.counts[learner] < goal.minEach);
  if (left === 0 && behind.length === 1) {
    const learner = behind[0];
    const need = goal.minEach - goal.counts[learner];
    return `${learner === 'kiur' ? 'Kiurul' : 'Kirsil'} on veel vaja ${need} ${exerciseWord(need)}`;
  }
  return `Veel ${left} ${exerciseWord(left)}`;
}

export function TeamGoalCard({ goal }: { goal: TeamGoalView }) {
  if (!goal.enabled) return null;
  const left = Math.max(goal.target - goal.total, 0);
  const holiday = goal.holiday;
  const title = holiday ? `${holiday.emoji} ${holiday.name} · ühine eesmärk` : '🤝 Ühine eesmärk';
  const each = goal.minEach > 0 ? `, kumbki vähemalt ${goal.minEach}` : '';
  return (
    <section className='team-goal' data-holiday={holiday ? 'true' : 'false'} data-reached={goal.reached ? 'true' : 'false'} aria-label='Ühine eesmärk'>
      <p className='team-goal-title'>
        <strong>{title}</strong>
        <span>{holiday ? holiday.range : goal.weekRange}</span>
      </p>
      <p className='team-goal-goal'>
        Koos {goal.target} {exerciseWord(goal.target)}{each}. Auhind mõlemale +{formatStars(goal.rewardStars)} ⭐{goal.doubled ? ' (vaheajal topelt!)' : ''}
      </p>
      <span className='team-goal-bar' aria-hidden>
        <span className='team-goal-bar-kiur' style={{ flex: goal.counts.kiur }} />
        <span className='team-goal-bar-kirsi' style={{ flex: goal.counts.kirsi }} />
        <span className='team-goal-bar-rest' style={{ flex: left }} />
      </span>
      <p className='team-goal-counts'>
        <span data-accent='blue'>Kiur {goal.counts.kiur}</span>
        <span className='team-goal-status'>{teamGoalStatus(goal)}</span>
        <span data-accent='pink'>Kirsi {goal.counts.kirsi}</span>
      </p>
    </section>
  );
}

// For the child pages, which have no shared summary request: fetches the goal
// itself after the page is up. Shows nothing offline or while loading.
export function TeamGoalLoader() {
  const [goal, setGoal] = useState<TeamGoalView | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/team-goal', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() as Promise<TeamGoalView> : null))
      .catch(() => null)
      .then((body) => { if (!cancelled && body) setGoal(body); });
    return () => { cancelled = true; };
  }, []);
  return goal ? <TeamGoalCard goal={goal} /> : null;
}
