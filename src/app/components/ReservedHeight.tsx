'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { parseReserve, RESERVE_MAX_HOLD_MS, RESERVE_SETTLE_MS, reserveScript } from '@/lib/reservedHeight';

// See lib/reservedHeight.ts. Wraps the blocks above the exercise grid: the
// outer box carries the reserved min-height, the inner one is measured.
export default function ReservedHeight({ storageKey, children }: { storageKey: string; children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  // A client-side navigation renders without the inline script running, so
  // apply the reservation here, still before the browser paints.
  useLayoutEffect(() => {
    const node = outer.current;
    if (!node || node.style.minHeight) return;
    try {
      const reserved = parseReserve(window.localStorage.getItem(storageKey));
      if (reserved) node.style.minHeight = `${reserved}px`;
    } catch {
      // Storage blocked: no reservation, the page simply behaves as before.
    }
  }, [storageKey]);

  useEffect(() => {
    const node = outer.current;
    const content = inner.current;
    if (!node || !content) return;
    let released = false;
    let settleTimer: number | null = null;

    // Store the settled height for the next visit and drop the reservation.
    // Later changes (the child opening the timetable, ticking a task) are
    // the child's own doing and are not remembered.
    const release = () => {
      if (released) return;
      released = true;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      const height = Math.round(content.getBoundingClientRect().height);
      node.style.minHeight = '';
      try {
        if (height > 0) window.localStorage.setItem(storageKey, String(height));
      } catch {
        // Storage full or blocked: the next visit just reserves nothing.
      }
    };
    const restartSettle = () => {
      if (released) return;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(release, RESERVE_SETTLE_MS);
    };

    const holdTimer = window.setTimeout(release, RESERVE_MAX_HOLD_MS);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(restartSettle);
    observer?.observe(content);
    restartSettle();

    return () => {
      observer?.disconnect();
      window.clearTimeout(holdTimer);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
    };
  }, [storageKey]);

  return (
    // The inline script sets min-height on this element before hydration.
    <div ref={outer} className='child-home-reserve' suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: reserveScript(storageKey) }} />
      <div ref={inner} className='child-home-reserve-content'>{children}</div>
    </div>
  );
}
