import db from '@/lib/db';
import { todayDateString } from '@/lib/appDate';
import { CHILD_PROFILES } from '@/lib/profiles';
import { rankFor } from '@/lib/korrutusmang/game';
import type { KmParentOverview } from '@/lib/korrutusmang/types';
import { capFor, crownTotal, getSettings, KM_LEARNERS, minutesThisWeek, parentFacts, totalXp, weekView } from '@/lib/server/korrutusmang/game';

// What the parent sees of Korrutusmäng: the settings, and per child today's
// time, rank, crowns, levels done and every fact with how well it is known.
export function parentKorrutusmangOverview(today = todayDateString()): KmParentOverview {
  const settings = getSettings();
  return {
    settings,
    week: weekView(today),
    children: KM_LEARNERS.map((learner) => {
      const facts = parentFacts(learner);
      const levelsDone = (db.prepare('SELECT COUNT(*) AS count FROM korrutusmang_progress WHERE learner = ? AND bestCrowns > 0').get(learner) as { count: number }).count;
      return {
        learner,
        name: CHILD_PROFILES[learner].name,
        cap: capFor(learner, today, settings),
        rank: rankFor(totalXp(learner)),
        crowns: crownTotal(learner),
        levelsDone,
        learnt: facts.filter((fact) => fact.level === 'learnt').length,
        minutesThisWeek: minutesThisWeek(learner, today),
        facts
      };
    })
  };
}
