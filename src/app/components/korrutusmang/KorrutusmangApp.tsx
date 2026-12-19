'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { crownsByLevel, levelStates, worldCrowns, worldOpen, type KmLevelState } from '@/lib/korrutusmang/rules';
import { formatStars } from '@/lib/formatStars';
import { findCompanion } from '@/lib/korrutusmang/game';
import { generateDuel, generateRound, KM_GENERATOR_VERSION, KM_WORLDS, reviewSlots } from '@/lib/korrutusmang/worlds';
import type { KmAnswer, KmDuelView, KmFact, KmGain, KmLearner, KmLevel, KmOverview, KmQuestion, KmRoundResult } from '@/lib/korrutusmang/types';
import KmDuelScreen from './KmDuelScreen';
import KmHud from './KmHud';
import KmMeScreen from './KmMeScreen';
import KmPlay from './KmPlay';
import KmScene from './KmScene';
import KmWeekScreen from './KmWeekScreen';
import { createKorrutusmangClient, dropPendingRound, flushPendingRounds, isPermanentRejection, keepPendingRound, KM_OFFLINE_MESSAGE, newActionId, type KmPendingRound } from './korrutusmangClient';

type Tab = 'map' | 'duel' | 'week' | 'me';

// What is being played: a level, a new duel challenge, or an answer to one.
type Round =
  | { kind: 'level'; level: KmLevel; review: KmFact[] }
  | { kind: 'duel'; world: number; duel: KmDuelView | null };

type Saved = 'saving' | 'saved' | 'failed' | 'queued';

type Screen =
  | { name: 'map' }
  | { name: 'intro'; level: KmLevel }
  | { name: 'play'; round: Round; questions: KmQuestion[]; seed: number; roundId: string; startedAt: string }
  | { name: 'result'; round: Round; result: KmRoundResult; gain: KmGain | null; duel: KmDuelView | null; saved: Saved; message?: string; retry?: () => void };

const TABS: Array<{ id: Tab; emoji: string; label: string }> = [
  { id: 'map', emoji: '🗺️', label: 'Kaart' },
  { id: 'duel', emoji: '⚔️', label: 'Duell' },
  { id: 'week', emoji: '🏆', label: 'Nädal' },
  { id: 'me', emoji: '🐾', label: 'Mina' }
];

const NAMES: Record<KmLearner, string> = { kiur: 'Kiur', kirsi: 'Kirsi' };

const KIND_LABEL: Record<KmLevel['kind'], string> = { avasta: 'Avasta', harjuta: 'Harjuta', boss: 'Lõpulahing' };

function Crowns({ count, label }: { count: number; label?: string }) {
  return (
    <span className='kmg-crowns' aria-label={label ?? `Kroone: ${count} / 3`}>
      {[0, 1, 2].map((index) => <span key={index} data-on={index < count}>👑</span>)}
    </span>
  );
}

// The winding path: each row is KM_ROW px tall and its node sits KM_OFFSETS[i % 4]
// px from the left (the same numbers as .kmg-node-row in korrutusmang.css).
const KM_ROW = 84;
const KM_OFFSETS = [8, 52, 92, 52];
const KM_NODE = 64;

function pathPoints(levels: KmLevel[]) {
  return levels.map((level, index) => {
    const size = level.kind === 'boss' ? KM_NODE + 12 : KM_NODE;
    return `${KM_OFFSETS[index % 4] + size / 2},${index * KM_ROW + KM_ROW / 2}`;
  }).join(' ');
}

function newSeed() {
  return Math.floor(Math.random() * 0xffffffff);
}

export default function KorrutusmangApp({ learner }: { learner: KmLearner }) {
  const client = useMemo(() => createKorrutusmangClient(learner), [learner]);
  const [overview, setOverview] = useState<KmOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'map' });
  const [tab, setTab] = useState<Tab>('map');

  useEffect(() => {
    let live = true;
    // Rounds finished offline go first, so the map shows their crowns.
    void flushPendingRounds(learner, client).then(() => client.overview()).then((result) => {
      if (!live) return;
      if (result.ok) setOverview(result.data);
      else setError(result.message);
    });
    const onOnline = () => {
      void flushPendingRounds(learner, client).then((latest) => { if (live && latest) setOverview(latest); });
    };
    window.addEventListener('online', onOnline);
    return () => { live = false; window.removeEventListener('online', onOnline); };
  }, [client, learner]);

  const crowns = useMemo(() => crownsByLevel(overview?.progress ?? []), [overview]);
  // On opening the map, bring the child's next level into view: a child in
  // world 4 should not have to scroll past three finished worlds to find it.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!overview || scrolled.current || tab !== 'map' || screen.name !== 'map') return;
    scrolled.current = true;
    document.querySelector('.kmg-node-row[data-current="true"]')?.scrollIntoView({ block: 'center' });
  }, [overview, tab, screen.name]);
  const startWorld = overview?.startWorld ?? 1;
  const companion = findCompanion(overview?.companion).emoji;

  const begin = (round: Round) => {
    const seed = newSeed();
    const questions = round.kind === 'level'
      ? generateRound(round.level.id, seed, round.review)
      : generateDuel(round.duel?.seed ?? seed, round.world);
    setScreen({ name: 'play', round, questions, seed: round.kind === 'duel' && round.duel ? round.duel.seed : seed, roundId: newActionId(), startedAt: new Date().toISOString() });
  };

  const startLevel = (level: KmLevel) => begin({ kind: 'level', level, review: (overview?.review ?? []).slice(0, reviewSlots(level)) });
  const startDuel = (duel: KmDuelView | null) => begin({ kind: 'duel', world: overview?.duelWorld ?? 1, duel });

  const save = (round: Round, seed: number, roundId: string, startedAt: string, answers: KmAnswer[], result: KmRoundResult) => {
    const retry = () => save(round, seed, roundId, startedAt, answers, result);
    setScreen({ name: 'result', round, result, gain: null, duel: null, saved: 'saving' });
    // Kept on the phone until the server has it, so closing the app while
    // offline does not lose the round.
    const pending: KmPendingRound = round.kind === 'level'
      ? { kind: 'finish', body: { clientRoundId: roundId, levelId: round.level.id, seed, startedAt, answers, review: round.review, generatorVersion: KM_GENERATOR_VERSION } }
      : { kind: 'duel', body: { action: round.duel ? 'answer' : 'start', duelId: round.duel?.id, clientRoundId: roundId, seed, world: round.world, startedAt, answers } };
    keepPendingRound(learner, pending);
    // Only a final refusal drops the round (isPermanentRejection); a server
    // error, an expired session or a rate limit keeps it for the next flush.
    const failed = (response: { ok: false; message: string; status: number; code?: string }) => {
      if (response.message === KM_OFFLINE_MESSAGE) {
        setScreen({ name: 'result', round, result, gain: null, duel: null, saved: 'queued', retry });
        return;
      }
      if (isPermanentRejection(response)) dropPendingRound(learner, roundId);
      setScreen({ name: 'result', round, result, gain: null, duel: null, saved: 'failed', message: response.message, retry });
    };
    if (pending.kind === 'finish') {
      void client.finish(pending.body).then((response) => {
        if (response.ok) {
          dropPendingRound(learner, roundId);
          setOverview(response.data.overview);
          setScreen({ name: 'result', round, result: response.data.result, gain: response.data.gain, duel: null, saved: 'saved' });
        } else failed(response);
      });
      return;
    }
    void client.duel(pending.body).then((response) => {
      if (response.ok) {
        dropPendingRound(learner, roundId);
        setOverview(response.data.overview);
        setScreen({ name: 'result', round, result, gain: response.data.gain, duel: response.data.duel, saved: 'saved' });
      } else failed(response);
    });
  };

  const chooseFriend = async (companionId: string) => {
    const response = await client.companion(companionId);
    if (response.ok) {
      setOverview(response.data);
      return null;
    }
    return response.message;
  };

  const backToTab = (next: Tab) => {
    setTab(next);
    setScreen({ name: 'map' });
  };

  if (screen.name === 'play') {
    const { round } = screen;
    const rivalName = overview?.rival.name ?? '';
    return (
      <main className='kmg-page' data-learner={learner} data-screen='play'>
        <KmScene world={round.kind === 'level' ? round.level.world : round.world} variant='play' />
        <KmPlay
          title={round.kind === 'level' ? round.level.title : 'Duell'}
          questions={screen.questions}
          mode={round.kind === 'level' ? { kind: 'level' } : { kind: 'duel', rivalName, rivalCompanion: findCompanion(overview?.rival.companion).emoji, ghost: round.duel?.ghost ?? null }}
          companion={companion}
          speedSeconds={overview?.speedSeconds ?? 0}
          onQuit={() => backToTab(round.kind === 'level' ? 'map' : 'duel')}
          onDone={(answers, result) => save(round, screen.seed, screen.roundId, screen.startedAt, answers, result)}
        />
      </main>
    );
  }

  if (screen.name === 'result') {
    return (
      <main className='kmg-page' data-learner={learner} data-screen='play'>
        <KmScene world={screen.round.kind === 'level' ? screen.round.level.world : screen.round.world} variant='play' />
        <KmResult screen={screen} rankTitle={overview?.rank.title ?? ''} me={learner} rivalName={overview?.rival.name ?? ''} companion={companion}
          onAgain={() => (screen.round.kind === 'level' ? startLevel(screen.round.level) : backToTab('duel'))}
          onMap={() => backToTab(screen.round.kind === 'level' ? 'map' : 'duel')} />
      </main>
    );
  }

  return (
    <main className='kmg-page' data-learner={learner} data-tab={tab}>
      <header className='kmg-header'>
        <Link className='practice-back-button' href={`/${learner}`}>← {NAMES[learner]}</Link>
        <h1 className='kmg-title'>Korrutusmäng</h1>
      </header>
      {overview ? <KmHud overview={overview} /> : null}
      {error ? <p className='kmg-error' role='alert'>{error}</p> : null}
      {!overview && !error ? <p className='kmg-loading'>Laen kaarti…</p> : null}
      {overview && overview.duels.incoming && tab !== 'duel' ? (
        <button type='button' className='kmg-banner kmg-challenge' onClick={() => setTab('duel')}>
          ⚔️ {overview.rival.name} kutsus sind duellile!
        </button>
      ) : null}
      {overview && tab === 'map' ? (
        <ol className='kmg-worlds'>
          {KM_WORLDS.map((world) => {
            const open = worldOpen(KM_WORLDS, world.id, startWorld, crowns);
            const [have, of] = worldCrowns(world, crowns);
            const states: Record<string, KmLevelState> = open ? levelStates(world, startWorld, crowns) : {};
            const currentLevelId = world.levels.find((level) => states[level.id] === 'open')?.id ?? null;
            return (
              <li key={world.id} className='kmg-world' data-open={open}>
                <div className='kmg-world-head'>
                  <span className='kmg-world-emoji' aria-hidden='true'>{world.emoji}</span>
                  <span className='kmg-world-text'>
                    <span className='kmg-world-name'>{world.id}. {world.name}</span>
                  </span>
                  {open ? <span className='kmg-world-count' aria-label={`Kroone ${have} / ${of}`}>👑 {have}/{of}</span> : <span className='kmg-world-lock'>{world.ready ? '🔒' : 'Tulekul'}</span>}
                </div>
                {open ? (
                  <div className='kmg-path-wrap'>
                    <KmScene world={world.id} variant='map' />
                    <svg className='kmg-path-line' width={160} height={world.levels.length * KM_ROW} aria-hidden='true'>
                      <polyline points={pathPoints(world.levels)} />
                      <polyline points={pathPoints(world.levels)} />
                    </svg>
                    <ol className='kmg-path'>
                      {world.levels.map((level) => {
                        const state = states[level.id] ?? 'locked';
                        const current = level.id === currentLevelId;
                        return (
                          <li key={level.id} className='kmg-node-row' data-current={current}>
                            <button
                              type='button'
                              className='kmg-node'
                              data-state={state}
                              data-kind={level.kind}
                              disabled={state === 'locked'}
                              onClick={() => setScreen({ name: 'intro', level })}
                              aria-label={`${level.index}. ${level.title}${state === 'locked' ? ' (lukus)' : ''}`}
                            >
                              <span className='kmg-node-emoji' aria-hidden='true'>{state === 'locked' ? '🔒' : level.emoji}</span>
                              {current ? <span className='kmg-node-bubble' aria-hidden='true'>Alusta!</span> : null}
                            </button>
                            <span className='kmg-node-text'>
                              <span className='kmg-node-kind'>{KIND_LABEL[level.kind]}</span>
                              <span className='kmg-node-title'>{level.title}</span>
                              <Crowns count={crowns.get(level.id) ?? 0} />
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
      {overview && tab === 'duel' ? <KmDuelScreen overview={overview} onStart={() => startDuel(null)} onAccept={(duel) => startDuel(duel)} /> : null}
      {overview && tab === 'week' ? <KmWeekScreen week={overview.week} learner={learner} /> : null}
      {overview && tab === 'me' ? <KmMeScreen overview={overview} onChoose={chooseFriend} /> : null}
      {overview ? (
        <nav className='kmg-tabs' aria-label='Korrutusmäng'>
          {TABS.map((item) => (
            <button key={item.id} type='button' className='kmg-tab' aria-current={tab === item.id ? 'page' : undefined} onClick={() => setTab(item.id)}
              data-alert={item.id === 'duel' && Boolean(overview.duels.incoming)}>
              <span className='kmg-tab-emoji' aria-hidden='true'>{item.emoji}</span>
              <span className='kmg-tab-label'>{item.label}</span>
            </button>
          ))}
        </nav>
      ) : null}
      {screen.name === 'intro' ? (
        <div className='kmg-sheet-backdrop' role='presentation' onClick={() => setScreen({ name: 'map' })}>
          <section className='kmg-sheet' role='dialog' aria-modal='true' aria-labelledby='kmg-sheet-title' onClick={(event) => event.stopPropagation()}>
            <p className='kmg-sheet-emoji' aria-hidden='true'>{screen.level.emoji}</p>
            <p className='kmg-node-kind'>{KIND_LABEL[screen.level.kind]}</p>
            <h2 id='kmg-sheet-title' className='kmg-sheet-title'>{screen.level.title}</h2>
            <p className='kmg-sheet-goal'>{screen.level.goal}</p>
            <p className='kmg-sheet-meta'>{screen.level.questionCount} ülesannet · 3 südant</p>
            <Crowns count={crowns.get(screen.level.id) ?? 0} label={`Parim tulemus: ${crowns.get(screen.level.id) ?? 0} krooni 3-st`} />
            <div className='kmg-result-actions'>
              <button type='button' className='kmg-primary' onClick={() => startLevel(screen.level)}>Alusta</button>
              <button type='button' className='kmg-secondary' onClick={() => setScreen({ name: 'map' })}>Tagasi</button>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}

const CONFETTI = ['✨', '👑', '⭐', '💎', '✨', '👑', '⭐', '✨', '💎', '👑'];

// After a round: crowns (level) or who won (duel), and what was gained.
function KmResult({ screen, rankTitle, me, rivalName, companion, onAgain, onMap }: {
  screen: Extract<Screen, { name: 'result' }>;
  rankTitle: string;
  me: KmLearner;
  rivalName: string;
  companion: string;
  onAgain: () => void;
  onMap: () => void;
}) {
  const { result, round, gain, duel } = screen;
  let emoji = result.finished ? (result.crowns === 3 ? '🏆' : companion) : '🌱';
  let title = result.finished ? 'Tase läbitud!' : 'Proovi uuesti';
  let subtitle = round.kind === 'level' ? round.level.title : '';
  const won = round.kind === 'level' ? result.finished : duel?.winner === me;
  if (round.kind === 'duel') {
    if (!duel || duel.status === 'open') {
      emoji = '⚔️';
      title = 'Kutse saadetud!';
      subtitle = `Kui ${rivalName} on oma vooru mänginud, näed duellide lehel võitjat.`;
    } else {
      emoji = duel.winner === 'draw' ? '🤝' : duel.winner === me ? '🏆' : '🛡️';
      title = duel.winner === 'draw' ? 'Viik!' : duel.winner === me ? 'Võitsid duelli!' : `Seekord võitis ${rivalName}`;
      subtitle = `Sina ${duel.opponentScore ?? 0} / 10 · ${rivalName} ${duel.challengerScore} / 10`;
    }
  }
  return (
    <>
      {won ? (
        <div className='kmg-confetti' aria-hidden='true'>
          {CONFETTI.map((item, index) => <span key={index} className={`kmg-confetti-${index + 1}`}>{item}</span>)}
        </div>
      ) : null}
      <section className='kmg-result' aria-live='polite'>
        {gain?.rankUp ? <p className='kmg-rankup'>🎖️ Uus tiitel: {rankTitle}!</p> : null}
        <p className='kmg-result-emoji' aria-hidden='true'>{emoji}</p>
        <h1 className='kmg-result-title'>{title}</h1>
        {subtitle ? <p className='kmg-result-level'>{subtitle}</p> : null}
        {round.kind === 'level' ? <Crowns count={result.crowns} label={`Selle vooru kroonid: ${result.crowns} / 3`} /> : null}
        <p className='kmg-result-line'>{round.kind === 'level' ? 'Kohe õigesti' : 'Õigeid vastuseid'}: {result.firstTryCorrect}/{result.total}</p>
        {round.kind === 'level' && !result.finished ? <p className='kmg-result-line'>Südamed said otsa. Proovi uuesti, iga kord läheb paremini!</p> : null}
        {gain ? (
          <ul className='kmg-gains'>
            {gain.xp ? <li>✨ +{gain.xp} kogemuspunkti</li> : null}
            {gain.crystals ? <li className='kmg-gain-gem'>💎 +{gain.crystals}</li> : null}
            {gain.fast ? <li>⚡ {gain.fast} {gain.fast === 1 ? 'välkkiire vastus' : 'välkkiiret vastust'}</li> : null}
            {gain.learnt ? <li>📜 {gain.learnt === 1 ? 'Selgeks sai 1 uus tehe!' : `Selgeks said ${gain.learnt} uut tehet!`}</li> : null}
            {gain.prizeStars ? <li>+{formatStars(gain.prizeStars)} ⭐ valvuri alistamise eest!</li> : null}
          </ul>
        ) : null}
        {screen.saved === 'saving' ? <p className='kmg-result-note'>Salvestan…</p> : null}
        {screen.saved === 'queued' ? (
          <div className='kmg-result-note' role='status'>
            <p>Internetti praegu ei ole. Voor on telefonis hoiul ja salvestub ise, kui ühendus tagasi tuleb.</p>
            {screen.retry ? <button type='button' className='kmg-secondary' onClick={screen.retry}>Proovi kohe uuesti</button> : null}
          </div>
        ) : null}
        {screen.saved === 'failed' ? (
          <div className='kmg-result-note' role='alert'>
            <p>{screen.message}</p>
            {screen.retry ? <button type='button' className='kmg-secondary' onClick={screen.retry}>Proovi salvestada uuesti</button> : null}
          </div>
        ) : null}
        <div className='kmg-result-actions'>
          {round.kind === 'level' ? (
            <button type='button' className='kmg-primary' onClick={onAgain} disabled={screen.saved === 'saving'}>Mängi uuesti</button>
          ) : null}
          <button type='button' className={round.kind === 'level' ? 'kmg-secondary' : 'kmg-primary'} onClick={onMap} disabled={screen.saved === 'saving'}>
            {round.kind === 'level' ? 'Tagasi kaardile' : 'Tagasi duellide juurde'}
          </button>
        </div>
      </section>
    </>
  );
}
