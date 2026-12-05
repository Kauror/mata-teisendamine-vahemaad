'use client';

import { findCompanion } from '@/lib/korrutusmang/game';
import type { KmOverview } from '@/lib/korrutusmang/types';

// The player strip above every tab: the friend, rank and experience towards
// the next rank, crystals and today's time.
export default function KmHud({ overview }: { overview: KmOverview }) {
  const { rank, cap } = overview;
  const companion = findCompanion(overview.companion);
  const left = Math.max(0, cap.capMinutes - cap.minutesUsed);
  return (
    <div className='kmg-hud'>
      <span className='kmg-hud-friend' aria-label={`Loomasõber: ${companion.name}`}>{companion.emoji}</span>
      <span className='kmg-hud-rank'>
        <span className='kmg-hud-title'>{rank.level}. {rank.title}</span>
        <progress className='kmg-hud-xp' max={rank.to === null ? 1 : rank.to - rank.from} value={rank.to === null ? 1 : rank.xp - rank.from}
          aria-label={rank.to === null ? `${rank.xp} kogemuspunkti` : `${rank.xp - rank.from} / ${rank.to - rank.from} kogemuspunkti järgmise tiitlini`} />
      </span>
      <span className='kmg-hud-gems' aria-label={`Kristalle: ${overview.crystals}`}>💎 {overview.crystals}</span>
      <span className='kmg-hud-time' data-locked={cap.locked} aria-label={cap.lifted ? 'Täna võib kauem mängida' : `Tänast mänguaega jäänud ${left} minutit`}>
        ⏳ {cap.lifted ? '∞' : `${left} min`}
      </span>
    </div>
  );
}
