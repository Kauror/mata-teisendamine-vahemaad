'use client';

import { formatStars } from '@/lib/formatStars';
import { dayWord } from '@/lib/history';
import type { KmLearner, KmWeekView } from '@/lib/korrutusmang/types';

const date = (value: string) => `${Number(value.slice(8, 10))}.${Number(value.slice(5, 7))}`;

// The weekly family challenge: both children's points (effort, so a
// first-grader and a fourth-grader race fairly), the shared family goal and
// last week's winner.
export default function KmWeekScreen({ week, learner }: { week: KmWeekView; learner: KmLearner }) {
  const best = Math.max(1, ...week.players.map((player) => player.points));
  const names = Object.fromEntries(week.players.map((player) => [player.learner, player.name])) as Record<KmLearner, string>;
  const last = week.lastWeek;
  return (
    <div className='kmg-tab-body'>
      {last ? (
        <p className='kmg-banner'>
          {last.winners.length ? `🏆 Eelmise nädala võitja: ${last.winners.map((winner) => names[winner]).join(' ja ')}!` : 'Eelmisel nädalal võitjat ei olnud.'}
          {last.familyReached ? ' 🤝 Pere eesmärk täitus!' : ''}
        </p>
      ) : null}
      <section className='kmg-panel' aria-labelledby='kmg-week'>
        <h2 id='kmg-week' className='kmg-panel-title'>Nädala võistlus <span className='kmg-panel-count'>{date(week.weekStart)}–{date(week.weekEnd)}</span></h2>
        <ol className='kmg-race'>
          {[...week.players].sort((left, right) => right.points - left.points).map((player) => (
            <li key={player.learner} className='kmg-racer' data-me={player.learner === learner}>
              <span className='kmg-racer-name'>{player.name}</span>
              <progress className='kmg-racer-bar' max={best} value={player.points} aria-label={`${player.name}: ${player.points} punkti`} />
              <span className='kmg-racer-points'>{player.points}</span>
              <span className='kmg-racer-detail'>👑 {player.crowns} · 📜 {player.learnt} · 📅 {player.days} {dayWord(player.days)} · ⚔️ {player.duelsWon}</span>
            </li>
          ))}
        </ol>
        <p className='kmg-panel-note'>
          Punkte saab iga uue krooni (1), iga selgeks õpitud tehte (3), iga mängupäeva (5) ja iga võidetud duelli (3) eest.
          {week.weeklyPrize > 0 ? ` Nädala võitja saab +${formatStars(week.weeklyPrize)} ⭐, kui on mänginud vähemalt ${week.minDays} päeval.` : ''}
        </p>
      </section>
      <section className='kmg-panel' aria-labelledby='kmg-family'>
        <h2 id='kmg-family' className='kmg-panel-title'>🤝 Pere eesmärk</h2>
        <progress className='kmg-family-bar' max={week.familyGoal} value={Math.min(week.familyGoal, week.familyCrowns)} aria-label={`Uusi kroone kokku ${week.familyCrowns}, eesmärk ${week.familyGoal}`} />
        <p className='kmg-panel-note'>
          Uusi kroone kokku: {week.familyCrowns}/{week.familyGoal}.
          {week.familyPrize > 0 ? ` Kui eesmärk täitub, saavad mõlemad +${formatStars(week.familyPrize)} ⭐.` : ''}
        </p>
      </section>
    </div>
  );
}
