'use client';

import { useEffect, useRef } from 'react';

// The stop-confirm panel sits in the runner's footer, below the question. When
// it is opened from the top of the page (the "Tagasi"/"Katkesta" link up
// there, audit 4.12 #18), it would open off screen on a phone, so it is
// scrolled into view, and "continue" gets the focus as the safe default.
export function useRevealStopConfirm(shown: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shown) return;
    const panel = ref.current;
    panel?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    panel?.querySelector<HTMLElement>('.stop-cancel-button')?.focus({ preventScroll: true });
  }, [shown]);
  return ref;
}
