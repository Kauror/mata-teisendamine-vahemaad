'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOffline } from '@/app/components/offline/OfflineProvider';
import PunktidBoard from '@/app/components/punktid/PunktidBoard';
import { initialSeat, punktidClient } from '@/app/components/punktid/punktidClient';
import { modeLabel, OF_NAME, resultLabel } from '@/app/components/punktid/punktidText';
import { POLL_MS, PUNKTID_NAMES, PUNKTID_PAGES, type GameView, type PunktidPlayer } from '@/lib/punktid/api';
import type { PunktidMove } from '@/lib/punktid/engine';

// One Punktid game, the board filling the screen under one slim bar (KO
// 19.12). The server is the referee: a tap places a preview dot, a second tap
// on it sends the move, and the answer is the new position. While it is the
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

  // A capture note shows for a moment, then the status line goes back to
  // whose turn it is.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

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
  const backHref = PUNKTID_PAGES.dashboard(seat ?? undefined);

  // No "Pane" button (KO 19.12): the first tap puts a preview dot, a tap on
  // that same dot places it, a tap elsewhere moves the preview.
  const tap = (x: number, y: number) => {
    if (preview && preview.x === x && preview.y === y) void send({ kind: 'dot', x, y });
    else setPreview({ x, y });
  };

  // One line over the board: what is going on, or what to do next.
  let status: { text: string; tone: 'info' | 'error' | 'turn' } | null = null;
  if (error) status = { text: error, tone: 'error' };
  else if (!running) status = { text: `Mäng läbi: ${resultLabel(game)}`, tone: 'info' };
  else if (!online) status = { text: 'Võrguühendus puudub. Laud on ainult vaatamiseks.', tone: 'info' };
  else if (notice) status = { text: notice, tone: 'turn' };
  else if (sending) status = { text: 'Panen…', tone: 'info' };
  else if (playing && game.myTurn) status = { text: preview ? 'Puuduta uuesti, et panna' : 'Sinu kord: puuduta vaba punkti', tone: 'turn' };
  else if (running) status = { text: game.mySeat === null ? `${OF_NAME[game.players[game.turn]]} kord · vaatad kõrvalt` : `${OF_NAME[game.players[game.turn]]} kord`, tone: 'info' };

  return (
    <main className={`pk-play pk-s0-${game.colors[0]} pk-s1-${game.colors[1]}`}>
      <header className='pk-bar'>
        <Link className='pk-icon' href={backHref} aria-label='Tagasi Punktide lehele'>←</Link>
        <div className='pk-chips' aria-label='Seis'>
          {[0, 1].map((side) => {
            const turn = running && game.turn === side;
            return (
              <div
                key={side}
                className={`pk-chip-score pk-score-${side}`}
                data-turn={turn ? 'true' : 'false'}
                data-me={game.mySeat === side ? 'true' : 'false'}
                aria-label={`${names[side]}${game.mySeat === side ? ' (sina)' : ''}: ${game.scores[side]}${turn ? ', käik' : ''}`}
              >
                <span className='pk-swatch-dot' aria-hidden='true' />
                <span className='pk-chip-name' aria-hidden='true'>{names[side]}</span>
                <strong className='pk-chip-value' aria-hidden='true'>{game.scores[side]}</strong>
              </div>
            );
          })}
        </div>
        <span className='pk-bar-mode' aria-label={`Mänguviis: ${modeLabel(game)}`}>{game.mode === 'target' && game.target ? `→${game.target}` : '∞'}</span>
        <button type='button' className='pk-icon' aria-label='Viimane käik' title='Viimane käik' disabled={!game.lastDot} onClick={() => setJump((value) => value + 1)}>⌖</button>
        {playing && (
          <button type='button' className='pk-icon pk-icon-danger' aria-label='Anna alla' title='Anna alla' disabled={!online || sending} onClick={() => setConfirmSurrender(true)}>⚑</button>
        )}
      </header>

      <div className='pk-stage'>
        <PunktidBoard game={game} preview={preview} canPlace={canPlace} onTap={tap} jumpSignal={jump} />
        {status && <p className='pk-status' data-tone={status.tone} role={status.tone === 'error' ? 'alert' : 'status'}>{status.text}</p>}
        {playing && confirmSurrender && (
          <div className='pk-sheet' role='alertdialog' aria-label='Kinnita alla andmine'>
            <p>Kas annad alla? Mäng lõpeb ja see loetakse kaotuseks, ükskõik mis on seis.</p>
            <div className='pk-controls'>
              <button type='button' className='pk-button pk-danger' disabled={!online || sending} onClick={() => void send({ kind: 'surrender' })}>Jah, annan alla</button>
              <button type='button' className='pk-button' onClick={() => setConfirmSurrender(false)}>Ei, mängin edasi</button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
