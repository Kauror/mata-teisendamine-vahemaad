'use client';

import { useState } from 'react';
import { companionsFor } from '@/lib/korrutusmang/game';
import type { KmOverview } from '@/lib/korrutusmang/types';
import KmFactGrid from './KmFactGrid';

// "Minu": the animal friends to find with crystals, the badges and the book
// of facts (which ones are already learnt).
export default function KmMeScreen({ overview, onChoose }: { overview: KmOverview; onChoose: (companionId: string) => Promise<string | null> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const earned = overview.badges.filter((badge) => badge.earned).length;

  const choose = async (companionId: string) => {
    setBusy(companionId);
    setMessage(await onChoose(companionId));
    setBusy(null);
  };

  return (
    <div className='kmg-tab-body'>
      <section className='kmg-panel' aria-labelledby='kmg-friends'>
        <h2 id='kmg-friends' className='kmg-panel-title'>Loomasõbrad</h2>
        <p className='kmg-panel-note'>Sõber on mängus alati sinuga ja ergutab sind. Uue sõbra saad kristallide eest.</p>
        {message ? <p className='kmg-error' role='alert'>{message}</p> : null}
        <ul className='kmg-friends'>
          {companionsFor(overview.learner).map((friend) => {
            const owned = overview.owned.includes(friend.id);
            const chosen = overview.companion === friend.id;
            const affordable = overview.crystals >= friend.cost;
            return (
              <li key={friend.id}>
                <button type='button' className='kmg-friend' data-state={chosen ? 'chosen' : owned ? 'owned' : affordable ? 'buy' : 'locked'}
                  disabled={chosen || busy !== null || (!owned && !affordable)} onClick={() => void choose(friend.id)}
                  aria-label={chosen ? `${friend.name}, valitud` : owned ? `Vali ${friend.name}` : `${friend.name}, maksab ${friend.cost} kristalli`}>
                  <span className='kmg-friend-emoji' aria-hidden='true'>{friend.emoji}</span>
                  <span className='kmg-friend-name'>{friend.name}</span>
                  <span className='kmg-friend-cost'>{chosen ? 'Valitud' : owned ? 'Vali' : `💎 ${friend.cost}`}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className='kmg-panel' aria-labelledby='kmg-badges'>
        <h2 id='kmg-badges' className='kmg-panel-title'>Märgid <span className='kmg-panel-count'>{earned}/{overview.badges.length}</span></h2>
        <ul className='kmg-badges'>
          {overview.badges.map((badge) => (
            <li key={badge.id} className='kmg-badge' data-earned={badge.earned}>
              <span className='kmg-badge-emoji' aria-hidden='true'>{badge.earned ? badge.emoji : '❔'}</span>
              <span className='kmg-badge-title'>{badge.title}</span>
              <span className='kmg-badge-text'>{badge.text}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className='kmg-panel'>
        <KmFactGrid facts={overview.facts} caption='Tarkuseraamat' />
      </section>
    </div>
  );
}
