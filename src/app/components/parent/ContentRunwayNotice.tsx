'use client';

import { runwaySummary, type Runway } from '@/lib/contentRunway';
import { CHILD_PROFILES } from '@/lib/profiles';
import { useParentResource } from './useParentApi';

// "Sisu hakkab otsa saama" (Kaur 19.12): the hand-made sets a child is close
// to finishing — the same facts the push notice to the parent's devices uses,
// so it is seen even on a phone with notifications off. Hidden while nothing
// is low.
export function ContentRunwayNotice() {
  const { data } = useParentResource<{ runways: Runway[] }>('contentRunway');
  if (!data || data.runways.length === 0) return null;
  return (
    <div className='pv-card device-binding-notice' role='status'>
      <p><strong>Sisu hakkab otsa saama</strong></p>
      {data.runways.map((runway) => (
        <p key={`${runway.learner}-${runway.setId}`} className='pv-hint'>
          {runway.emoji} {CHILD_PROFILES[runway.learner].name} · {runway.label}: {runwaySummary(runway)}
        </p>
      ))}
      <p className='pv-hint'>Palu uusi ülesandeid juurde teha.</p>
    </div>
  );
}
