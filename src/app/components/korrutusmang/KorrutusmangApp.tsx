'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { crownsByLevel, levelStates, worldCrowns, worldOpen, type KmLevelState } from '@/lib/korrutusmang/rules';
import { KM_WORLDS } from '@/lib/korrutusmang/worlds';
import type { KmAnswer, KmLearner, KmLevel, KmOverview, KmRoundResult } from '@/lib/korrutusmang/types';
import KmPlay from './KmPlay';
import { createKorrutusmangClient, newActionId } from './korrutusmangClient';

type Screen =
  | { name: 'map' }
  | { name: 'intro'; level: KmLevel }
  | { name: 'play'; level: KmLevel; seed: number; roundId: string; startedAt: string }
  | { name: 'result'; level: KmLevel; result: KmRoundResult; saved: 'saving' | 'saved' | 'failed'; message?: string; retry?: () => void };

const NAMES: Record<KmLearner, string> = { kiur: 'Kiur', kirsi: 'Kirsi' };

const KIND_LABEL: Record<KmLevel['kind'], string> = { avasta: 'Avasta', harjuta: 'Harjuta', boss: 'Lõputase' };

function Crowns({ count, label }: { count: number; label?: string }) {
  return (
    <span className='kmg-crowns' aria-label={label ?? `Kroone: ${count} / 3`}>
      {[0, 1, 2].map((index) => <span key={index} data-on={index < count}>👑</span>)}
    </span>
  );
}

function newSeed() {
  return Math.floor(Math.random() * 0xffffffff);
}

export default function KorrutusmangApp({ learner }: { learner: KmLearner }) {
  const client = useMemo(() => createKorrutusmangClient(learner), [learner]);
  const [overview, setOverview] = useState<KmOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'map' });

  useEffect(() => {
    let live = true;
    void client.overview().then((result) => {
      if (!live) return;
      if (result.ok) setOverview(result.data);
      else setError(result.message);
    });
    return () => { live = false; };
  }, [client]);

  const crowns = useMemo(() => crownsByLevel(overview?.progress ?? []), [overview]);
  const startWorld = overview?.startWorld ?? 1;

  const start = (level: KmLevel) => setScreen({ name: 'play', level, seed: newSeed(), roundId: newActionId(), startedAt: new Date().toISOString() });

  const save = (level: KmLevel, seed: number, roundId: string, startedAt: string, answers: KmAnswer[], result: KmRoundResult) => {
    const retry = () => save(level, seed, roundId, startedAt, answers, result);
    setScreen({ name: 'result', level, result, saved: 'saving' });
    void client.finish({ clientRoundId: roundId, levelId: level.id, seed, startedAt, answers }).then((response) => {
      if (response.ok) {
        setOverview(response.data.overview);
        setScreen({ name: 'result', level, result: response.data.result, saved: 'saved' });
      } else {
        setScreen({ name: 'result', level, result, saved: 'failed', message: response.message, retry });
      }
    });
  };

  if (screen.name === 'play') {
    return (
      <main className='kmg-page' data-learner={learner}>
        <KmPlay
          level={screen.level}
          seed={screen.seed}
          onQuit={() => setScreen({ name: 'map' })}
          onDone={(answers, result) => save(screen.level, screen.seed, screen.roundId, screen.startedAt, answers, result)}
        />
      </main>
    );
  }

  if (screen.name === 'result') {
    const { result, level } = screen;
    return (
      <main className='kmg-page' data-learner={learner}>
        <section className='kmg-result' aria-live='polite'>
          <p className='kmg-result-emoji' aria-hidden='true'>{result.finished ? (result.crowns === 3 ? '🏆' : '🎉') : '🌱'}</p>
          <h1 className='kmg-result-title'>{result.finished ? 'Tase läbitud!' : 'Proovi uuesti'}</h1>
          <p className='kmg-result-level'>{level.title}</p>
          <Crowns count={result.crowns} label={`Selle vooru kroonid: ${result.crowns} / 3`} />
          <p className='kmg-result-line'>Esimese korraga õigesti: {result.firstTryCorrect} / {result.total}</p>
          {!result.finished ? <p className='kmg-result-line'>Südamed said otsa, aga kõik, mida õppisid, jääb meelde.</p> : null}
          {screen.saved === 'saving' ? <p className='kmg-result-note'>Salvestan…</p> : null}
          {screen.saved === 'failed' ? (
            <div className='kmg-result-note' role='alert'>
              <p>{screen.message}</p>
              {screen.retry ? <button type='button' className='kmg-secondary' onClick={screen.retry}>Proovi salvestada uuesti</button> : null}
            </div>
          ) : null}
          <div className='kmg-result-actions'>
            <button type='button' className='kmg-primary' onClick={() => start(level)} disabled={screen.saved === 'saving'}>Mängi uuesti</button>
            <button type='button' className='kmg-secondary' onClick={() => setScreen({ name: 'map' })} disabled={screen.saved === 'saving'}>Kaardile</button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className='kmg-page' data-learner={learner}>
      <header className='kmg-header'>
        <Link className='practice-back-button' href={`/${learner}`}>← {NAMES[learner]}</Link>
        <h1 className='kmg-title'>Korrutusmäng</h1>
      </header>
      {error ? <p className='kmg-error' role='alert'>{error}</p> : null}
      {!overview && !error ? <p className='kmg-loading'>Laen kaarti…</p> : null}
      {overview ? (
        <ol className='kmg-worlds'>
          {KM_WORLDS.map((world) => {
            const open = worldOpen(KM_WORLDS, world.id, startWorld, crowns);
            const [have, of] = worldCrowns(world, crowns);
            const states: Record<string, KmLevelState> = open ? levelStates(world, startWorld, crowns) : {};
            return (
              <li key={world.id} className='kmg-world' data-open={open}>
                <div className='kmg-world-head'>
                  <span className='kmg-world-emoji' aria-hidden='true'>{world.emoji}</span>
                  <span className='kmg-world-text'>
                    <span className='kmg-world-name'>{world.id}. {world.name}</span>
                    <span className='kmg-world-desc'>{world.description}</span>
                  </span>
                  {open ? <span className='kmg-world-count' aria-label={`Kroone ${have} / ${of}`}>👑 {have}/{of}</span> : <span className='kmg-world-lock'>{world.ready ? '🔒' : 'Tulekul'}</span>}
                </div>
                {open ? (
                  <ol className='kmg-path'>
                    {world.levels.map((level) => {
                      const state = states[level.id] ?? 'locked';
                      return (
                        <li key={level.id} className='kmg-node-row'>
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
                ) : null}
              </li>
            );
          })}
        </ol>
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
              <button type='button' className='kmg-primary' onClick={() => start(screen.level)}>Alusta</button>
              <button type='button' className='kmg-secondary' onClick={() => setScreen({ name: 'map' })}>Tagasi</button>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
