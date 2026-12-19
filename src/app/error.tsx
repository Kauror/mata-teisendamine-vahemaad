'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { reportClientError } from '@/lib/clientErrorReport';

// A page that crashed shows this instead of a blank screen (audit 19.12 R5),
// and the error is reported for the parent's Today view.
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError({ message: error.message || error.name, stack: error.stack, digest: error.digest });
  }, [error]);
  return (
    <main className='container offline-fallback'>
      <h1>Midagi läks valesti.</h1>
      <button type='button' onClick={reset}>Proovi uuesti</button>
      <Link href='/' className='dashboard-history-link'>Avalehele</Link>
    </main>
  );
}
