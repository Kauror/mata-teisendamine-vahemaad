'use client';

import { CHILD_PROFILES } from '@/lib/profiles';
import { findCompanion } from '@/lib/korrutusmang/game';
import type { KmDuelView, KmLearner, KmOverview } from '@/lib/korrutusmang/types';

// Duels are not live: one child plays ten questions and the other answers
// the challenge later on their own phone, racing the first one's "ghost".
// Each plays at their own level, so the score is about effort.
export default function KmDuelScreen({ overview, onStart, onAccept }: { overview: KmOverview; onStart: () => void; onAccept: (duel: KmDuelView) => void }) {
  const { incoming, outgoing, recent } = overview.duels;
  const rival = overview.rival;
  const me = overview.learner;
  const locked = overview.cap.locked;
  const outcome = (duel: KmDuelView) => {
    if (duel.winner === 'draw') return '🤝 Viik';
    return duel.winner === me ? '🏆 Võitsid' : `${rival.name} võitis`;
  };
  const score = (duel: KmDuelView, learner: KmLearner) => (duel.challenger === learner ? duel.challengerScore : duel.opponentScore ?? 0);

  return (
    <div className='kmg-tab-body'>
      <section className='kmg-panel kmg-versus' aria-labelledby='kmg-duel'>
        <h2 id='kmg-duel' className='kmg-panel-title'>Duell</h2>
        <div className='kmg-versus-row' aria-hidden='true'>
          <span className='kmg-versus-side'><span className='kmg-versus-emoji'>{findCompanion(overview.companion).emoji}</span>Sina</span>
          <span className='kmg-versus-swords'>⚔️</span>
          <span className='kmg-versus-side'><span className='kmg-versus-emoji'>{findCompanion(rival.companion).emoji}</span>{rival.name}</span>
        </div>
        {incoming ? (
          <>
            <p className='kmg-banner'>{rival.name} kutsus sind duellile. Tema tulemus on {incoming.challengerScore}/10. Kas suudad paremini?</p>
            <button type='button' className='kmg-primary' onClick={() => onAccept(incoming)} disabled={locked}>Võta väljakutse vastu</button>
          </>
        ) : outgoing ? (
          <p className='kmg-panel-note'>Sinu tulemus on {outgoing.challengerScore}/10. Kui {rival.name} on oma vooru mänginud, selgub siin võitja.</p>
        ) : (
          <>
            <p className='kmg-panel-note'>Kumbki lahendab 10 ülesannet oma tasemel. Võidab see, kellel on rohkem õigeid vastuseid. Kui tulemus on sama, võidab kiirem.</p>
            <button type='button' className='kmg-primary' onClick={onStart} disabled={locked}>Kutsu {CHILD_PROFILES[rival.learner].genitive} duellile</button>
          </>
        )}
      </section>
      {recent.length ? (
        <section className='kmg-panel' aria-labelledby='kmg-duel-history'>
          <h2 id='kmg-duel-history' className='kmg-panel-title'>Viimased duellid</h2>
          <ul className='kmg-duel-list'>
            {recent.map((duel) => (
              <li key={duel.id} data-won={duel.winner === me}>
                <span>{outcome(duel)}</span>
                <span className='kmg-duel-score'>{score(duel, me)} : {score(duel, rival.learner)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
