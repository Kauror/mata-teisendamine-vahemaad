import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import PunktidBoard from '@/app/components/punktid/PunktidBoard';
import { applyMove, newPosition, PUNKTID_SIZE, replay, type PunktidMove, type RecordedMove, type Seat } from '@/lib/punktid/engine';
import { END_REASON_LABELS, type GameView } from '@/lib/punktid/api';

// Playable mockup of the full-screen Punktid board (KO 19.12): the real board
// component and the real rules engine, no server. One device plays both
// sides in turn (hot seat). Built into one HTML file by
// scripts/build-punktid-mockup.mjs.

const NAMES = ['Kiur', 'Kirsi'] as const;
const STORE = 'punktid-mockup-v2';

type Saved = { target: number | null; moves: RecordedMove[] };

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '') as Saved;
    if (Array.isArray(saved.moves)) return saved;
  } catch {
    // A fresh game.
  }
  return { target: null, moves: [] };
}

function App() {
  const [saved, setSaved] = useState<Saved>(load);
  const [preview, setPreview] = useState<{ x: number; y: number } | null>(null);
  const [jump, setJump] = useState(0);
  const [sheet, setSheet] = useState<'none' | 'new' | 'surrender'>(saved.moves.length === 0 ? 'new' : 'none');
  const [mode, setMode] = useState<'endless' | 'target'>(saved.target ? 'target' : 'endless');
  const [goal, setGoal] = useState(String(saved.target ?? 10));
  const [round, setRound] = useState(0);

  const rules = { size: PUNKTID_SIZE, target: saved.target };
  const position = useMemo(() => replay(saved.moves, rules), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => localStorage.setItem(STORE, JSON.stringify(saved)), [saved]);

  const running = position.result === null;
  const game: GameView = {
    id: 'mockup', players: ['kiur', 'kirsi'], mySeat: position.turn, opponent: null,
    mode: saved.target ? 'target' : 'endless', target: saved.target, status: running ? 'running' : 'finished',
    turn: position.turn, myTurn: running, moveCount: position.moveCount, scores: position.scores,
    startedAt: '', lastMoveAt: null, finishedAt: null, winnerSeat: position.result?.winner ?? null, endReason: position.result?.reason ?? null,
    size: position.size, cells: position.cells, captures: position.captures, lastDot: position.lastDot, colors: ['blue', 'pink']
  };

  const play = (seat: Seat, move: PunktidMove) => {
    applyMove(position, seat, move, rules);
    setSaved({ ...saved, moves: [...saved.moves, { seat, move }] });
    setPreview(null);
  };

  const tap = (x: number, y: number) => {
    if (preview && preview.x === x && preview.y === y) play(position.turn, { kind: 'dot', x, y });
    else setPreview({ x, y });
  };

  const startNew = () => {
    const n = Number(goal);
    const target = mode === 'target' && Number.isInteger(n) && n > 0 ? n : null;
    setSaved({ target, moves: [] });
    setPreview(null);
    setSheet('none');
    setRound((value) => value + 1);
  };

  // Only the end of the game gets a line over the board (KO 19.12).
  let status: string | null = null;
  if (!running) {
    const result = position.result!;
    const who = result.winner === null ? 'Viik' : `${NAMES[result.winner]} võitis`;
    status = `Mäng läbi: ${who} ${position.scores[0]} : ${position.scores[1]} (${END_REASON_LABELS[result.reason]})`;
  }

  return (
    <main className='pk-play pk-s0-blue pk-s1-pink'>
      <header className='pk-bar'>
        <button type='button' className='pk-icon' aria-label='Tagasi' title='Tagasi' onClick={() => setSheet('new')}>←</button>
        <div className='pk-chips' aria-label='Seis'>
          {([0, 1] as const).map((side) => (
            <div key={side} className={`pk-chip-score pk-score-${side}`} data-turn={running && position.turn === side ? 'true' : 'false'} data-me='false'>
              <span className='pk-swatch-dot' aria-hidden='true' />
              <span className='pk-chip-name'>{NAMES[side]}</span>
              <strong className='pk-chip-value'>{position.scores[side]}</strong>
            </div>
          ))}
        </div>
        <span className='pk-bar-mode'>{saved.target ? `→${saved.target}` : '∞'}</span>
        <button type='button' className='pk-icon' aria-label='Viimane käik' title='Viimane käik' disabled={!position.lastDot} onClick={() => setJump((value) => value + 1)}>⌖</button>
        {running && <button type='button' className='pk-icon pk-icon-danger' aria-label='Anna alla' title='Anna alla' onClick={() => setSheet('surrender')}>⚑</button>}
      </header>
      <div className='pk-stage'>
        <PunktidBoard key={round} game={game} preview={preview} canPlace={running && sheet === 'none'} onTap={tap} jumpSignal={jump} />
        {status && <p className='pk-status' data-tone='info' role='status'>{status}</p>}
        {sheet === 'surrender' && (
          <div className='pk-sheet' role='alertdialog' aria-label='Kinnita alla andmine'>
            <p>{NAMES[position.turn]}, kas annad alla? Mäng lõpeb ja see loetakse kaotuseks, ükskõik mis on seis.</p>
            <div className='pk-controls'>
              <button type='button' className='pk-button pk-danger' onClick={() => { play(position.turn, { kind: 'surrender' }); setSheet('none'); }}>Jah, annan alla</button>
              <button type='button' className='pk-button' onClick={() => setSheet('none')}>Ei, mängin edasi</button>
            </div>
          </div>
        )}
        {sheet === 'new' && (
          <form className='pk-sheet pk-sheet-plain' onSubmit={(event) => { event.preventDefault(); startNew(); }}>
            <p>Päris rakenduses viib „←“ tagasi mängude nimekirja, kus võib olla mitu pooleli mängu. Selles kavandis saad siit mängu jätkata või otsast alustada (üks seade, mõlemad pooled kordamööda, {NAMES[0]} alustab).</p>
            <label className='pk-radio'><input type='radio' name='mode' checked={mode === 'endless'} onChange={() => setMode('endless')} /> Lõputu</label>
            <label className='pk-radio'><input type='radio' name='mode' checked={mode === 'target'} onChange={() => setMode('target')} /> Kes enne kogub</label>
            {mode === 'target' && (
              <label className='pk-target'><span>Mitu punkti</span><input type='number' inputMode='numeric' min={1} max={999} value={goal} onChange={(event) => setGoal(event.target.value)} /></label>
            )}
            <div className='pk-controls'>
              {saved.moves.length > 0 && <button type='button' className='pk-button pk-primary' onClick={() => setSheet('none')}>Jätka mängu</button>}
              <button type='submit' className={`pk-button${saved.moves.length > 0 ? '' : ' pk-primary'}`}>Alusta otsast</button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
// Keep the tree-shaker from dropping the engine's newPosition import path.
void newPosition;
