'use client';

import { useParentResource } from './useParentApi';

type Summary = { count: number; latest: Array<{ createdAt: string; message: string; url: string | null }> };

function when(iso: string) {
  return new Date(iso).toLocaleString('et-EE', { timeZone: 'Europe/Tallinn', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Audit 19.12 C3: errors the children's phones hit used to vanish. Shown on
// the parent's Today view only when there were any in the last 7 days, with
// the newest few. ("viga" is the same in the nominative and the partitive, so
// the count needs no agreement word.)
export function ClientErrorsNotice() {
  const { data } = useParentResource<Summary>('clientErrors');
  if (!data || data.count <= 0) return null;
  return (
    <div className='pv-card device-binding-notice' role='status'>
      <p><strong>Telefonides {data.count} viga viimase 7 päeva jooksul.</strong></p>
      {data.latest.map((item, index) => (
        <p key={`${item.createdAt}-${index}`} className='pv-hint'>{when(item.createdAt)}{item.url ? ` ${item.url}` : ''}: {item.message}</p>
      ))}
    </div>
  );
}
