'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useOffline } from '@/app/components/offline/OfflineProvider';
import { initialSeat, punktidClient, rememberSeat } from '@/app/components/punktid/punktidClient';
import { dayLabel, modeLabel, OF_NAME, resultLabel, whenLabel, WITH_NAME } from '@/app/components/punktid/punktidText';
import PunktidIcon from '@/app/components/punktid/PunktidIcon';
import {
  childSeatOfPath,
  PUNKTID_COLOR_NAMES,
  PUNKTID_COLORS,
  PUNKTID_NAMES,
  PUNKTID_PAGES,
  PUNKTID_PLAYERS,
  TARGET_MAX,
  TARGET_MIN,
  type DashboardResponse,
  type GameSummary,
  type PunktidMode,
  type PunktidPlayer
} from '@/lib/punktid/api';

// The Punktid front page: running games (waiting for your move first),
// challenges, the colour picker, the scoreboard and the finished games. In the
// parent area it also has the seat switch; on a child's own page
// (/kiur/punktid) the seat is that child and there is no switch.
export default function PunktidDashboard() {
  const params = useSearchParams();
  const childSeat = childSeatOfPath(usePathname());
  const router = useRouter();
  const { online } = useOffline();
  const [seat, setSeat] = useState<PunktidPlayer | null>(null);
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [challenging, setChallenging] = useState<PunktidPlayer | null>(null);
  const [mode, setMode] = useState<PunktidMode>('endless');
  const [target, setTarget] = useState('20');

  useEffect(() => setSeat(initialSeat(params.get('seat'))), [params]);

  const load = useCallback(async (forSeat: PunktidPlayer) => {
    const result = await punktidClient.dashboard(forSeat);
    if (result.ok) {
      setData(result.data);
      setError('');
    } else setError(result.error.message);
  }, []);

  useEffect(() => {
    if (seat) void load(seat);
  }, [seat, load]);

  // Back to the front: someone may have moved meanwhile.
  useEffect(() => {
    if (!seat) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void load(seat);
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [seat, load]);

  const pickSeat = (next: PunktidPlayer) => {
    rememberSeat(next);
    setSeat(next);
    setChallenging(null);
    router.replace(PUNKTID_PAGES.dashboard(next), { scroll: false });
  };

  const start = async (opponent: PunktidPlayer) => {
    if (!seat) return;
    const goal = Number(target);
    if (mode === 'target' && (!Number.isInteger(goal) || goal < TARGET_MIN || goal > TARGET_MAX)) {
      setError(`Kirjuta eesmärgiks täisarv ${TARGET_MIN}–${TARGET_MAX}.`);
      return;
    }
    setBusy(true);
    const result = await punktidClient.start(seat, opponent, mode, mode === 'target' ? goal : null);
    setBusy(false);
    if (result.ok) router.push(PUNKTID_PAGES.game(result.data.game.id, seat));
    else {
      setError(result.error.message);
      void load(seat);
    }
  };

  const pickColor = async (color: (typeof PUNKTID_COLORS)[number]) => {
    if (!seat) return;
    setBusy(true);
    const result = await punktidClient.color(seat, color);
    setBusy(false);
    if (result.ok) setData(result.data);
    else setError(result.error.message);
  };

  const myColor = seat && data ? data.colors[seat] : null;
  const locked = busy || !online;

  return (
    <main className='pk-page'>
      <div className='pk-shell'>
        <Link className='pk-back' href={childSeat ? `/${childSeat}` : '/vanem'}>{childSeat ? '← Avalehele' : '← Vanema ala'}</Link>
        <header className='pk-head'>
          <h1 className='pk-title'><PunktidIcon size={36} /><span>Punktid</span></h1>
          {seat && <p className='pk-muted'>{childSeat ? `Tere, ${PUNKTID_NAMES[seat]}!` : `Mängid ${OF_NAME[seat]} kohal.`}</p>}
        </header>

        {!childSeat && (
          <section className='pk-panel' aria-labelledby='pk-seat-title'>
            <h2 id='pk-seat-title'>Kelle kohal mängid?</h2>
            <div className='pk-seats' role='group' aria-label='Kelle kohal mängid'>
              {PUNKTID_PLAYERS.map((player) => (
                <button key={player} type='button' className='pk-chip' aria-pressed={seat === player} onClick={() => pickSeat(player)}>{PUNKTID_NAMES[player]}</button>
              ))}
            </div>
          </section>
        )}

        {!online && <p className='pk-note' role='status'>Võrguühendus puudub. Mänge saab vaadata, aga mitte käia ega alustada.</p>}
        {error && <p className='pk-error' role='alert'>{error}</p>}
        {!data && !error && <p className='pk-muted'>Laadin…</p>}

        {data && seat && (
          <>
            <section className='pk-panel' aria-labelledby='pk-running-title'>
              <h2 id='pk-running-title'>Pooleli mängud</h2>
              {data.running.length === 0 ? <p className='pk-muted'>Pooleli mänge pole. Alusta allpool uut.</p> : (
                <ul className='pk-games'>
                  {data.running.map((game) => <RunningGame key={game.id} game={game} seat={seat} />)}
                </ul>
              )}
            </section>

            <section className='pk-panel' aria-labelledby='pk-new-title'>
              <h2 id='pk-new-title'>Uus mäng</h2>
              {data.challengeable.length === 0 ? <p className='pk-muted'>Sul on juba mäng pooleli igaühega.</p> : (
                <div className='pk-challenge'>
                  <div className='pk-seats' role='group' aria-label='Kellega mängida'>
                    {data.challengeable.map((player) => (
                      <button key={player} type='button' className='pk-chip' aria-pressed={challenging === player} onClick={() => setChallenging(challenging === player ? null : player)}>
                        Mängi {WITH_NAME[player]}
                      </button>
                    ))}
                  </div>
                  {challenging && (
                    <form className='pk-form' onSubmit={(event) => { event.preventDefault(); void start(challenging); }}>
                      <fieldset className='pk-modes'>
                        <legend>Mänguviis</legend>
                        <label className='pk-radio'><input type='radio' name='pk-mode' checked={mode === 'endless'} onChange={() => setMode('endless')} /> Lõputu</label>
                        <label className='pk-radio'><input type='radio' name='pk-mode' checked={mode === 'target'} onChange={() => setMode('target')} /> Kes enne kogub</label>
                        {mode === 'target' && (
                          <label className='pk-target'>
                            <span>Mitu punkti</span>
                            <input type='number' inputMode='numeric' min={TARGET_MIN} max={TARGET_MAX} value={target} onChange={(event) => setTarget(event.target.value)} />
                          </label>
                        )}
                      </fieldset>
                      <p className='pk-muted'>{PUNKTID_NAMES[challenging]} alustab esimese käiguga.</p>
                      <button type='submit' className='pk-button pk-primary' disabled={locked}>Alusta mängu {WITH_NAME[challenging]}</button>
                    </form>
                  )}
                </div>
              )}
            </section>

            <section className='pk-panel' aria-labelledby='pk-color-title'>
              <h2 id='pk-color-title'>{OF_NAME[seat]} täppide värv</h2>
              <div className='pk-swatches' role='radiogroup' aria-label='Täppide värv'>
                {PUNKTID_COLORS.map((color) => (
                  <button key={color} type='button' role='radio' aria-checked={myColor === color} aria-label={PUNKTID_COLOR_NAMES[color]} className={`pk-swatch pk-fill-${color}`} disabled={locked} onClick={() => void pickColor(color)} />
                ))}
              </div>
            </section>

            <section className='pk-panel' aria-labelledby='pk-score-title'>
              <h2 id='pk-score-title'>Edetabel</h2>
              <div className='pk-table-wrap'>
                <table className='pk-table'>
                  <thead>
                    <tr><th scope='col'>Mängija</th><th scope='col'>Mänge</th><th scope='col'>Võite</th><th scope='col'>Kaotusi</th><th scope='col'>Viike</th><th scope='col'>Püütud</th><th scope='col'>Suurim võit</th></tr>
                  </thead>
                  <tbody>
                    {data.scoreboard.players.map(({ player, line }) => (
                      <tr key={player}>
                        <th scope='row'>{PUNKTID_NAMES[player]}</th>
                        <td>{line.played}</td><td>{line.wins}</td><td>{line.losses}</td><td>{line.draws}</td><td>{line.captured}</td><td>{line.biggestWin ?? '–'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.scoreboard.pairs.length > 0 && (
                <>
                  <h3>Paarid</h3>
                  <ul className='pk-pairs'>
                    {data.scoreboard.pairs.map(({ pair, lines }) => (
                      <li key={pair.join(':')}>
                        <strong>{PUNKTID_NAMES[pair[0]]} – {PUNKTID_NAMES[pair[1]]}</strong>
                        <span>võidud {lines[0].wins} : {lines[1].wins}, viike {lines[0].draws}</span>
                        <span className='pk-muted'>püütud {lines[0].captured} : {lines[1].captured}, suurim võit {lines[0].biggestWin ?? '–'} / {lines[1].biggestWin ?? '–'}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            <section className='pk-panel' aria-labelledby='pk-finished-title'>
              <h2 id='pk-finished-title'>Lõpetatud mängud</h2>
              {data.finished.length === 0 ? <p className='pk-muted'>Veel pole ühtki mängu lõpetatud.</p> : (
                <ul className='pk-games'>
                  {data.finished.map((game) => (
                    <li key={game.id}>
                      <Link className='pk-game' href={PUNKTID_PAGES.game(game.id, seat)}>
                        <strong>{PUNKTID_NAMES[game.players[0]]} – {PUNKTID_NAMES[game.players[1]]}</strong>
                        <span>{resultLabel(game)}</span>
                        <small className='pk-muted'>{modeLabel(game)} · lõppes {dayLabel(game.finishedAt)}</small>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function RunningGame({ game, seat }: { game: GameSummary; seat: PunktidPlayer }) {
  const mine = game.mySeat ?? 0;
  const theirs = mine === 0 ? 1 : 0;
  return (
    <li>
      <Link className='pk-game' href={PUNKTID_PAGES.game(game.id, seat)} data-my-turn={game.myTurn ? 'true' : 'false'}>
        <strong>{game.opponent ? `vs ${PUNKTID_NAMES[game.opponent]}` : ''}</strong>
        <span className='pk-turn-pill'>{game.myTurn ? 'Sinu kord' : 'Vastase kord'}</span>
        <span>{game.scores[mine]} : {game.scores[theirs]} · {modeLabel(game)}</span>
        <small className='pk-muted'>{game.lastMoveAt ? `viimane käik ${whenLabel(game.lastMoveAt)}` : `alustatud ${whenLabel(game.startedAt)}`}</small>
      </Link>
    </li>
  );
}
