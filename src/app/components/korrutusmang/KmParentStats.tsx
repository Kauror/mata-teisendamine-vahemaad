'use client';

import { formatStars } from '@/lib/formatStars';
import { questionWord, starWord } from '@/lib/history';
import type { KmFact, KmParentStats as Stats, KmPlaySpan } from '@/lib/korrutusmang/types';
import { KM_FACT_LEVEL_LABEL } from './KmFactGrid';

// Number agreement for the counts on this page: nominative after exactly 1,
// partitive otherwise ("1 voor", "3 vooru").
const word = (one: string, many: string) => (count: number) => (count === 1 ? one : many);
const roundWord = word('voor', 'vooru');
const winWord = word('võit', 'võitu');
const lossWord = word('kaotus', 'kaotust');
const drawWord = word('viik', 'viiki');

const WEEKDAY = ['P', 'E', 'T', 'K', 'N', 'R', 'L'];

function weekday(date: string) {
  return WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()];
}

function dayMonth(date: string) {
  const [, month, day] = date.split('-');
  return `${Number(day)}.${Number(month)}`;
}

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString('et-EE', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit' });
}

function stars(value: number) {
  const text = formatStars(value);
  return `${text} ${starWord(text)}`;
}

function factText(fact: Pick<KmFact, 'a' | 'b' | 'op'>) {
  return fact.op === 'mul' ? `${fact.a} × ${fact.b}` : `${fact.a} : ${fact.b}`;
}

function minutesText(seconds: number) {
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

function SpanTiles({ title, span }: { title: string; span: KmPlaySpan }) {
  return (
    <div className='kmg-stats-block'>
      <h4>{title}</h4>
      <dl className='kmg-stats-tiles'>
        <div><dt>Mänguaeg</dt><dd>{span.minutes} min</dd></div>
        <div><dt>Voore</dt><dd>{span.rounds}</dd></div>
        <div><dt>Ülesandeid</dt><dd>{span.questions}</dd></div>
        <div><dt>Esimesel katsel õigesti</dt><dd>{span.firstTryPercent === null ? '–' : `${span.firstTryPercent}%`}</dd></div>
      </dl>
    </div>
  );
}

// One child's Korrutusmäng statistics for the parent: today and this week,
// the last seven days, totals, stars from the game, duels, how well the
// tables are known and the latest rounds. Read-only.
export default function KmParentStats({ name, stats }: { name: string; stats: Stats }) {
  const { totals, current } = stats;
  const busiest = Math.max(1, ...stats.days.map((day) => day.minutes));
  const factOrder = ['learnt', 'growing', 'shaky', 'new'] as const;

  return (
    <div className='kmg-stats'>
      <SpanTiles title='Täna' span={stats.today} />
      <SpanTiles title='Sel nädalal' span={stats.week} />

      <div className='kmg-stats-block'>
        <h4>Viimased 7 päeva</h4>
        <ol className='kmg-stats-days' aria-label={`${name}: mänguaeg viimasel seitsmel päeval`}>
          {stats.days.map((day) => (
            <li key={day.date} aria-label={`${dayMonth(day.date)}: ${day.minutes} min, ${day.rounds} ${roundWord(day.rounds)}`}>
              <span className='kmg-stats-bar-value' aria-hidden='true'>{day.minutes || ''}</span>
              <span className='kmg-stats-bar' aria-hidden='true'>
                <span style={{ blockSize: `${Math.round((day.minutes / busiest) * 100)}%` }} />
              </span>
              <span className='kmg-stats-bar-day' aria-hidden='true'>{weekday(day.date)}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className='kmg-stats-block'>
        <h4>Kokku</h4>
        <dl className='kmg-stats-tiles'>
          <div><dt>Voore</dt><dd>{totals.rounds}</dd></div>
          <div><dt>Mänguaeg</dt><dd>{totals.minutes} min</dd></div>
          <div><dt>Kroone</dt><dd>👑 {totals.crowns} / {totals.crownsPossible}</dd></div>
          <div><dt>Tasemeid läbitud</dt><dd>{totals.levelsDone} / {totals.levelsTotal}</dd></div>
          <div><dt>Valvureid alistatud</dt><dd>{totals.bossesBeaten} / 8</dd></div>
          <div><dt>Esimesel katsel õigesti</dt><dd>{totals.firstTryPercent === null ? '–' : `${totals.firstTryPercent}%`}</dd></div>
          <div><dt>Kogemuspunkte</dt><dd>{totals.xp}</dd></div>
          <div><dt>Kristalle</dt><dd>💎 {totals.crystals}</dd></div>
        </dl>
        <p className='kmg-stats-note'>
          Praegu: {current.worldEmoji} {current.worldName}{current.levelTitle ? `, järgmine tase „${current.levelTitle}”` : ', kõik avatud tasemed on läbitud'}.
          {' '}Kokku {totals.questions} {questionWord(totals.questions)}.
        </p>
      </div>

      <div className='kmg-stats-block'>
        <h4>Tähed mängust: {stars(stats.stars.total)}</h4>
        <ul className='kmg-stats-list'>
          <li>Voorude eest: {stars(stats.stars.rounds)}</li>
          <li>Valvurite alistamise eest: {stars(stats.stars.boss)}</li>
          <li>Nädala võidu eest: {stars(stats.stars.weekly)}</li>
          <li>Pere eesmärgi eest: {stars(stats.stars.family)}</li>
        </ul>
        <p className='kmg-stats-note'>
          Duellid: {stats.duels.wins} {winWord(stats.duels.wins)}, {stats.duels.losses} {lossWord(stats.duels.losses)}, {stats.duels.draws} {drawWord(stats.duels.draws)}.
        </p>
      </div>

      <div className='kmg-stats-block'>
        <h4>Tehted</h4>
        <ul className='kmg-stats-list'>
          {factOrder.map((level) => <li key={level}>{KM_FACT_LEVEL_LABEL[level][0].toUpperCase()}{KM_FACT_LEVEL_LABEL[level].slice(1)}: {stats.facts[level]}</li>)}
        </ul>
        {stats.weakest.length ? (
          <p className='kmg-stats-note'>
            Kõige raskemad: {stats.weakest.map((fact) => `${factText(fact)} (vale ${fact.wrong}, õige ${fact.firstTry})`).join(', ')}.
          </p>
        ) : <p className='kmg-stats-note'>Raskeid tehteid veel ei ole.</p>}
      </div>

      <div className='kmg-stats-block'>
        <h4>Viimased voorud</h4>
        {stats.recent.length ? (
          <ol className='kmg-stats-recent'>
            {stats.recent.map((round, index) => (
              <li key={`${round.completedAt}-${index}`}>
                <span className='kmg-stats-when'>{dayMonth(round.playDate)} kell {timeOf(round.completedAt)}</span>
                <span className='kmg-stats-what'>
                  {round.duel ? '⚔️ Duell' : `${round.levelTitle}${round.world ? ` (${round.world}. maailm)` : ''}`}
                  {' · '}{round.duel ? '' : round.finished ? `${'👑'.repeat(round.crowns) || '0 krooni'} · ` : 'pooleli jäänud · '}
                  {round.firstTryCorrect}/{round.total} esimesel katsel · {minutesText(round.seconds)}
                </span>
              </li>
            ))}
          </ol>
        ) : <p className='kmg-stats-note'>{name} pole veel ühtegi vooru mänginud.</p>}
      </div>
    </div>
  );
}
