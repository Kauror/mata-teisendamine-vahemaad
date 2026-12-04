'use client';

import { useEffect, useState } from 'react';
import type { StatsDay, StatsOverview } from '@/lib/stats';
import { CHILD_PROFILES } from '@/lib/profiles';

const CHART_W = 640;
const CHART_H = 180;
const PAD_LEFT = 10;
const PAD_RIGHT = 10;
const PAD_TOP = 10;
const PAD_BOTTOM = 26;
const PLOT_H = CHART_H - PAD_TOP - PAD_BOTTOM;
const PLOT_W = CHART_W - PAD_LEFT - PAD_RIGHT;

function shortDate(date: string) {
  const [, month, day] = date.split('-');
  return `${Number(day)}.${Number(month)}`;
}

function axisTicks(days: StatsDay[]) {
  if (days.length === 0) return [] as Array<{ index: number; label: string }>;
  const step = Math.max(1, Math.floor(days.length / 6));
  const ticks: Array<{ index: number; label: string }> = [];
  for (let i = 0; i < days.length; i += step) ticks.push({ index: i, label: shortDate(days[i].date) });
  return ticks;
}

function ExercisesChart({ days, max }: { days: StatsDay[]; max: number }) {
  const groupW = PLOT_W / Math.max(days.length, 1);
  const barW = Math.max(1.5, groupW * 0.34);
  const scale = (value: number) => (max > 0 ? (value / max) * PLOT_H : 0);
  const baseY = PAD_TOP + PLOT_H;
  return <svg className='stats-chart' viewBox={`0 0 ${CHART_W} ${CHART_H}`} role='img' aria-label='Harjutusi päevas'>
    <line className='stats-axis' x1={PAD_LEFT} y1={baseY} x2={CHART_W - PAD_RIGHT} y2={baseY} />
    {days.map((day, i) => {
      const groupX = PAD_LEFT + i * groupW;
      const kiurH = scale(day.kiur.exercises);
      const kirsiH = scale(day.kirsi.exercises);
      return <g key={day.date}>
        <rect className='stats-bar' data-child='kiur' x={groupX + groupW / 2 - barW - 0.5} y={baseY - kiurH} width={barW} height={kiurH} rx={1.5} />
        <rect className='stats-bar' data-child='kirsi' x={groupX + groupW / 2 + 0.5} y={baseY - kirsiH} width={barW} height={kirsiH} rx={1.5} />
      </g>;
    })}
    {axisTicks(days).map((tick) => <text key={tick.index} className='stats-tick' x={PAD_LEFT + tick.index * groupW + groupW / 2} y={CHART_H - 8} textAnchor='middle'>{tick.label}</text>)}
  </svg>;
}

function LineChart({ days, kiurValue, kirsiValue, max, ariaLabel, asPercent = false }: {
  days: StatsDay[];
  kiurValue: (day: StatsDay) => number | null;
  kirsiValue: (day: StatsDay) => number | null;
  max: number;
  ariaLabel: string;
  asPercent?: boolean;
}) {
  const stepX = days.length > 1 ? PLOT_W / (days.length - 1) : 0;
  const baseY = PAD_TOP + PLOT_H;
  const y = (value: number) => baseY - (max > 0 ? (value / max) * PLOT_H : 0);
  const coordsFor = (getValue: (day: StatsDay) => number | null) => days
    .map((day, i) => ({ x: PAD_LEFT + i * stepX, value: getValue(day) }))
    .filter((point): point is { x: number; value: number } => point.value !== null)
    .map((point) => ({ x: point.x, y: y(point.value) }));
  const series = [
    { child: 'kiur', coords: coordsFor(kiurValue) },
    { child: 'kirsi', coords: coordsFor(kirsiValue) }
  ];
  return <svg className='stats-chart' viewBox={`0 0 ${CHART_W} ${CHART_H}`} role='img' aria-label={ariaLabel}>
    <line className='stats-axis' x1={PAD_LEFT} y1={baseY} x2={CHART_W - PAD_RIGHT} y2={baseY} />
    {asPercent && <line className='stats-guide' x1={PAD_LEFT} y1={y(50)} x2={CHART_W - PAD_RIGHT} y2={y(50)} />}
    {series.map((line) => <g key={line.child} data-child={line.child}>
      {line.coords.length > 1 && <polyline className='stats-line' points={line.coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')} />}
      {line.coords.map((c, i) => <circle key={i} className='stats-point' cx={c.x} cy={c.y} r={2.4} />)}
    </g>)}
    {axisTicks(days).map((tick) => <text key={tick.index} className='stats-tick' x={PAD_LEFT + tick.index * stepX} y={CHART_H - 8} textAnchor='middle'>{tick.label}</text>)}
  </svg>;
}

function StatsContent({ overview }: { overview: StatsOverview }) {
  const { days, maxExercisesInADay, totals } = overview;
  const maxTrophies = Math.max(1, totals.kiur.trophies, totals.kirsi.trophies);
  return <div className='history-stats-content'>
    <p className='stats-range'>Viimased 30 päeva ({shortDate(overview.from)} – {shortDate(overview.to)})</p>
    <div className='stats-totals'>{(['kiur', 'kirsi'] as const).map((child) => <div key={child} className='stats-total-card' data-child={child}>
      <h2>{CHILD_PROFILES[child].name}</h2>
      <div className='stats-total-row'><span>Harjutusi</span><strong>{totals[child].exercises}</strong></div>
      <div className='stats-total-row'><span>Täpsus</span><strong>{totals[child].accuracyPercent}%</strong></div>
      <div className='stats-total-row'><span>Karikaid</span><strong>{totals[child].trophies} 🏆</strong></div>
    </div>)}</div>
    <div className='stats-legend'><span><i data-child='kiur' /> Kiur</span><span><i data-child='kirsi' /> Kirsi</span></div>
    <section className='stats-section'><h2>Harjutusi päevas</h2><div className='stats-chart-scroll'><ExercisesChart days={days} max={maxExercisesInADay} /></div></section>
    <section className='stats-section'><h2>Täpsus (%)</h2><div className='stats-chart-scroll'><LineChart days={days} max={100} asPercent ariaLabel='Täpsuse trend' kiurValue={(day) => day.kiur.questions > 0 ? Math.round(day.kiur.correct / day.kiur.questions * 100) : null} kirsiValue={(day) => day.kirsi.questions > 0 ? Math.round(day.kirsi.correct / day.kirsi.questions * 100) : null} /></div></section>
    <section className='stats-section'><h2>Karikate jooks</h2><div className='stats-chart-scroll'><LineChart days={days} max={maxTrophies} ariaLabel='Karikate kogunemine' kiurValue={(day) => day.kiurTrophiesToDate} kirsiValue={(day) => day.kirsiTrophiesToDate} /></div></section>
  </div>;
}

// startOpen: opened from the history page's 📊 button, which is already the
// child's "show statistics" tap; a second tap on the accordion was needed
// (audit 4.12). The 📊 button has its own class now: sharing
// .history-stats-toggle with this accordion header gave it two CSS rules.
export default function HistoryStats({ startOpen = false }: { startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [overview, setOverview] = useState<StatsOverview | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open || overview || error) return;
    const controller = new AbortController();
    fetch('/api/stats', { cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((data: StatsOverview) => setOverview(data))
      .catch((reason) => { if (reason?.name !== 'AbortError') setError(true); });
    return () => controller.abort();
  }, [open, overview, error]);

  return <section className='history-stats-accordion'>
    <button type='button' className='history-stats-toggle' aria-expanded={open} aria-controls='history-statistics' onClick={() => setOpen((value) => !value)}>
      <span>📊 Statistika</span><span aria-hidden>{open ? '−' : '+'}</span>
    </button>
    {open && <div id='history-statistics'>{error ? <p className='error'>Statistika laadimine ebaõnnestus.</p> : overview ? <StatsContent overview={overview} /> : <p>Laadin statistikat…</p>}</div>}
  </section>;
}
