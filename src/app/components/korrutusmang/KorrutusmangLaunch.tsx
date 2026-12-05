import Link from 'next/link';
import type { ReactNode } from 'react';

// The game's own door on the child's page (Kaur 5.12: "a cool button,
// animated"): a strip of the dusk forest with twinkling stars, a floating
// crown and a gold shimmer that sweeps across. Motion stops under
// prefers-reduced-motion; there is no sound.
export default function KorrutusmangLaunch({ href, doneToday, offlineNote }: { href: string; doneToday: number; offlineNote: ReactNode }) {
  return (
    <Link className='kmg-launch' href={href} aria-label={`Korrutusmäng: seikle edasi${doneToday ? `, täna mängitud ${doneToday} ${doneToday === 1 ? 'kord' : 'korda'}` : ''}`}>
      <span className='kmg-launch-sky' aria-hidden='true'>
        {Array.from({ length: 7 }, (_, index) => <span key={index} className={`kmg-launch-star kmg-launch-star-${index + 1}`} />)}
        <span className='kmg-launch-moon' />
        <span className='kmg-launch-ridge' />
        <span className='kmg-launch-trees'>🌲🌲🌳🌲🌲🌲🌳🌲</span>
        <span className='kmg-launch-shine' />
      </span>
      <span className='kmg-launch-crown' aria-hidden='true'>👑</span>
      <span className='kmg-launch-copy' aria-hidden='true'>
        <strong className='kmg-launch-title'>Korrutusmäng</strong>
        <span className='kmg-launch-sub'>Seikle edasi!</span>
      </span>
      <span className='kmg-launch-go' aria-hidden='true'>▶</span>
      {doneToday ? <span className='kmg-launch-done' aria-hidden='true'>✓{doneToday > 1 ? ` ${doneToday}×` : ''}</span> : null}
      {offlineNote}
    </Link>
  );
}
