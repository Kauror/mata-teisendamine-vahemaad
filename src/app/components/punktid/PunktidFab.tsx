'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import PunktidIcon from '@/app/components/punktid/PunktidIcon';
import { punktidClient } from '@/app/components/punktid/punktidClient';
import { PUNKTID_PAGES, type ChildPunktidPlayer } from '@/lib/punktid/api';

// The child's way into Punktid (KO 19.12, mockup C): a small button that
// floats in the bottom corner of the home page, smaller than an exercise tile.
// The red number is how many games wait for this child's move, a new
// challenge included. It is asked for again whenever the app comes back to
// the front; offline the button stays and the number keeps its last value.
export default function PunktidFab({ learner }: { learner: ChildPunktidPlayer }) {
  const [waiting, setWaiting] = useState(0);

  const load = useCallback(async () => {
    const result = await punktidClient.childWaiting(learner);
    if (result.ok) setWaiting(result.data.count);
  }, [learner]);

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

  const label = waiting > 0
    ? `Punktid: ${waiting === 1 ? 'üks mäng ootab' : `${waiting} mängu ootavad`} sinu käiku`
    : 'Punktid';

  return (
    <Link className='pk-fab' href={PUNKTID_PAGES.dashboard(learner, 'child')} aria-label={label} title='Punktid'>
      <PunktidIcon size={56} />
      {waiting > 0 && <span className='pk-badge' aria-hidden='true'>{waiting > 9 ? '9+' : waiting}</span>}
    </Link>
  );
}
