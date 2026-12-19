'use client';

import './globals.css';
import { useEffect } from 'react';
import { reportClientError } from '@/lib/clientErrorReport';

// When the root layout itself fails, Next.js renders this in its place, so it
// brings its own <html> and <body> (audit 19.12 R5). "Avalehele" is a full
// page load: the app's own layout and router may be what broke.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError({ message: error.message || error.name, stack: error.stack, digest: error.digest });
  }, [error]);
  return (
    <html lang='et'>
      <body>
        <main className='container offline-fallback'>
          <h1>Midagi läks valesti.</h1>
          <button type='button' onClick={reset}>Proovi uuesti</button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href='/' className='dashboard-history-link'>Avalehele</a>
        </main>
      </body>
    </html>
  );
}
