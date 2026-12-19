'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import PunktidIcon from '@/app/components/punktid/PunktidIcon';
import { punktidClient } from '@/app/components/punktid/punktidClient';
import { PUNKTID_NAMES, PUNKTID_PAGES, type PunktidPlayer } from '@/lib/punktid/api';

const PARENTS: PunktidPlayer[] = ['kaur', 'kairi'];

// Punktid on the parent's Täna view (KO 19.12): one button for Kaur and one
// for Kairi, each opening the game menu already in that parent's seat. The
// red number is how many games wait for that parent's move.
export default function PunktidParentCard() {
  const [counts, setCounts] = useState<Partial<Record<PunktidPlayer, number>>>({});

  const load = useCallback(async () => {
    const result = await punktidClient.parentWaiting();
    if (result.ok) setCounts(result.data.counts);
  }, []);

  useEffect(() => {
    void load();
    const onFront = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onFront);
    window.addEventListener('focus', onFront);
    return () => {
      document.removeEventListener('visibilitychange', onFront);
      window.removeEventListener('focus', onFront);
    };
  }, [load]);

  return (
    <section className='pv-card pv-km' aria-labelledby='pv-pk-title'>
      <h2 className='pv-h' id='pv-pk-title'><span className='pk-card-title'><PunktidIcon size={22} />Punktid</span></h2>
      <div className='pk-parent-buttons'>
        {PARENTS.map((parent) => {
          const waiting = counts[parent] ?? 0;
          return (
            <Link
              key={parent}
              className='pv-km-play pk-parent-button'
              href={PUNKTID_PAGES.dashboard(parent, 'parent')}
              aria-label={`${PUNKTID_NAMES[parent]}${waiting > 0 ? `: ${waiting === 1 ? 'üks mäng ootab' : `${waiting} mängu ootavad`} käiku` : ''}`}
            >
              <strong>{PUNKTID_NAMES[parent]}</strong>
              <small>{waiting > 0 ? 'Sinu käik' : 'Ava mängud'}</small>
              {waiting > 0 && <span className='pk-badge' aria-hidden='true'>{waiting > 9 ? '9+' : waiting}</span>}
            </Link>
          );
        })}
      </div>
    </section>
  );
}
