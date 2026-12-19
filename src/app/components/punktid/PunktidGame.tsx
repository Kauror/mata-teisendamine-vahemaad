'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOffline } from '@/app/components/offline/OfflineProvider';
import PunktidBoard from '@/app/components/punktid/PunktidBoard';
import { initialSeat, punktidClient } from '@/app/components/punktid/punktidClient';
import { modeLabel, resultLabel } from '@/app/components/punktid/punktidText';
import { POLL_MS, PUNKTID_NAMES, PUNKTID_PAGES, type GameView, type PunktidPlayer } from '@/lib/punktid/api';
import type { PunktidMove } from '@/lib/punktid/engine';

// One Punktid game. The server is the referee: a tap only places a preview
// dot, "Pane" sends it, and the answer is the new position. While it is the
// opponent's turn the page asks for news every few seconds, and whenever the
// app comes back to the front. Offline the board is read-only.
export default function PunktidGame({ gameId }: { gameId: string }) {
  const params = useSearchParams();
  const { online } = useOffline();
  const [seat, setSeat] = useState<PunktidPlayer | null>(null);
  const [game, setGame] = useState<GameView | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<{ x: number; y: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmSurrender, setConfirmSurrender] = useState(false);
  const [jump, setJump] = useState(0);
  const moveCount = useRef<number | undefined>(undefined);

  useEffect(() => setSeat(initialSeat(params.get('seat'))), [params]);

  const refresh = useCallback(async (forSeat: PunktidPlayer) => {
    const result = await punktidClient.game(forSeat, gameId, moveCount.current);
    if (!result.ok) {
      if (result.error.code !== 'offline') setError(result.error.message);
      return;
    }
    setError('');
    if ('game' in result.data) {
      const next = result.data.game;
      moveCount.current = next.moveCount;
      setGame(next);
      // A preview on a point that is no longer free goes away.
      setPreview((current) => (current && next.cells[current.y * next.size + current.x] !== '.' ? null : current));
    }
  }, [gameId]);

  useEffect(() => {
    if (seat) void refresh(seat);
  }, [seat, refresh]);

  const waiting = Boolean(game && game.status === 'running' && !game.myTurn);
  useEffect(() => {
    if (!seat || !waiting || !online) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(seat);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [seat, waiting, online, refresh]);

  useEffect(() => {
    if (!seat) return;
    const onFront = () => {
      if (document.visibilityState === 'visible') void refresh(seat);
    };
    document.addEventListener('visibilitychange', onFront);
    window.addEventListener('focus', onFront);
    return () => {
      document.removeEventListener('visibilitychange', onFront);
      window.removeEventListener('focus', onFront);
    };
  }, [seat, refresh]);

  const send = async (move: PunktidMove) => {
    if (!seat || !game) return;
    setSending(true);
    setNotice('');
    const result = await punktidClient.move(seat, game.id, move, game.moveCount);
    setSending(false);
    setConfirmSurrender(false);
    if (result.ok) {
      const next = result.data.game;
      const before = game.scores[game.mySeat ?? 0];
      moveCount.current = next.moveCount;
      setGame(next);
      setPreview(null);
      setError('');
      const gained = next.scores[game.mySeat ?? 0] - before;
      if (gained > 0) setNotice(`Püüdsid ${gained === 1 ? 'ühe täpi' : `${gained} täppi`}!`);
      return;
    }
    if (result.error.game) {
      moveCount.current = result.error.game.moveCount;
      setGame(result.error.game);
      setPreview(null);
    }
    setError(result.error.message);
  };

  if (!game) {
    return (
      <main className='pk-page'>
        <div className='pk-shell'>
          <Link className='pk-back' href={PUNKTID_PAGES.dashboard(seat ?? undefined)}>← Punktid</Link>
          {error ? <p className='pk-error' role='alert'>{error}</p> : <p className='pk-muted'>Laadin mängu…</p>}
        </div>
      </main>
    );
  }

  const running = game.status === 'running';
  const playing = game.mySeat !== null && running;
  const canPlace = playing && game.myTurn && online && !sending;
  const names = game.players.map((player) => PUNKTID_NAMES[player]);

  return (
    <main className='pk-page pk-game-page'>
      <div className='pk-shell'>
        <Link className='pk-back' href={PUNKTID_PAGES.dashboard(seat ?? undefined)}>← Punktid</Link>
        <header className={`pk-scores pk-s0-${game.colors[0]} pk-s1-${game.colors[1]}`} aria-label='Seis'>
          {[0, 1].map((side) => (
            <div key={side} className={`pk-score pk-score-${side}`} data-turn={running && game.turn === side ? 'true' : 'false'}>
              <span className={`pk-swatch-dot pk-dot-${side}`} aria-hidden='true' />
              <span className='pk-score-name'>{names[side]}{game.mySeat === side ? ' (sina)' : ''}</span>
              <strong className='pk-score-value'>{game.scores[side]}</strong>
              {running && game.turn === side && <span className='pk-turn-pill'>{game.mySeat === side ? 'Sinu kord' : 'Käib'}</span>}
            </div>
          ))}
        </header>
        <p className='pk-muted pk-mode'>{modeLabel(game)}{game.mySeat === null ? ' · vaatad kõrvalt' : ''}</p>
        {!running && <p className='pk-result' role='status'>Mäng läbi: {resultLabel(game)}</p>}
        {!online && <p className='pk-note' role='status'>Võrguühendus puudub. Laud on ainult vaatamiseks.</p>}
        {error && <p className='pk-error' role='alert'>{error}</p>}
        {notice && <p className='pk-note' role='status'>{notice}</p>}

        <PunktidBoard game={game} preview={preview} canPlace={canPlace} onTap={(x, y) => setPreview({ x, y })} jumpSignal={jump} />

        <div className='pk-controls'>
          <button type='button' className='pk-button' disabled={!game.lastDot} onClick={() => setJump((value) => value + 1)}>Viimane käik</button>
          {playing && (
            <button type='button' className='pk-button pk-primary' disabled={!canPlace || !preview} onClick={() => preview && void send({ kind: 'dot', x: preview.x, y: preview.y })}>Pane</button>
          )}
          {playing && <button type='button' className='pk-button' disabled={!canPlace} onClick={() => void send({ kind: 'pass' })}>Pass</button>}
          {playing && !confirmSurrender && <button type='button' className='pk-button' disabled={!online || sending} onClick={() => setConfirmSurrender(true)}>Anna alla</button>}
        </div>
        {playing && confirmSurrender && (
          <div className='pk-confirm' role='alertdialog' aria-label='Kinnita alla andmine'>
            <p>Kas annad alla? Mäng lõpeb ja see loetakse kaotuseks, ükskõik mis on seis.</p>
            <div className='pk-controls'>
              <button type='button' className='pk-button pk-danger' disabled={!online || sending} onClick={() => void send({ kind: 'surrender' })}>Jah, annan alla</button>
              <button type='button' className='pk-button' onClick={() => setConfirmSurrender(false)}>Ei, mängin edasi</button>
            </div>
          </div>
        )}
        {playing && game.myTurn && !preview && online && <p className='pk-muted'>Puuduta vaba punkti, siis vajuta „Pane“. Ühe sõrmega liigutad lauda, kahega suurendad.</p>}
      </div>
    </main>
  );
}
