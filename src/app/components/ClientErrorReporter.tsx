'use client';

import { useEffect } from 'react';
import { describeThrown, reportClientError } from '@/lib/clientErrorReport';

// Reports uncaught browser errors and unhandled promise rejections to the
// server (audit 19.12 C3). Mounted once in the root layout; renders nothing.
export default function ClientErrorReporter() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      const thrown = event.error ? describeThrown(event.error) : { message: event.message };
      reportClientError(thrown);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      reportClientError(describeThrown(event.reason));
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}
