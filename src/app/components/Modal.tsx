'use client';

import { useEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Whether a wheel or touch-move scroll gesture is stopped: everything outside
// the dialog, so the page behind it does not scroll. The page's own styles are
// left alone (overflow:hidden on <body> re-clipped what the page draws, such as
// the badge tooltips behind the "Eile" recap).
export function blocksPageScroll(dialog: { contains(node: Node | null): boolean } | null, target: EventTarget | null): boolean {
  return !dialog || !dialog.contains(target as Node | null);
}

// Where Tab (or Shift+Tab) moves focus so it never leaves the dialog: the
// other end when it would step out, null when the browser may move it.
export function trappedFocusTarget<T>(focusable: readonly T[], active: T | null, shift: boolean): T | null {
  if (focusable.length === 0) return null;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const inside = active !== null && focusable.includes(active);
  if (shift && (active === first || !inside)) return last;
  if (!shift && (active === last || !inside)) return first;
  return null;
}

// The one modal dialog (audit 4.12 P3: nine copies of this markup had no
// Escape, focus trap or scroll lock). Escape calls onClose — the dialog's own
// "Ei" / "Selge" — Tab stays inside the dialog, and the page behind does not
// scroll while it is open. The markup and classes are the ones the copies
// used (.task-modal-backdrop / .task-modal), so styles and tests still match.
export function Modal({ titleId, onClose, className, backdropClassName, decoration, dataAttributes, children }: {
  titleId: string;
  onClose: () => void;
  // Extra classes for the inner .task-modal and the backdrop.
  className?: string;
  backdropClassName?: string;
  // Drawn on the backdrop behind the dialog (a celebration).
  decoration?: ReactNode;
  // data-* attributes of the inner dialog (styles key on them).
  dataAttributes?: Record<`data-${string}`, string | undefined>;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    const stopPageScroll = (event: Event) => {
      if (blocksPageScroll(dialog, event.target)) event.preventDefault();
    };
    // A button with autoFocus already holds focus; otherwise take the first.
    if (dialog && !dialog.contains(document.activeElement)) dialog.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const target = trappedFocusTarget(focusable, active, event.shiftKey);
      if (focusable.length === 0 || target) event.preventDefault();
      target?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('wheel', stopPageScroll, { passive: false });
    document.addEventListener('touchmove', stopPageScroll, { passive: false });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('wheel', stopPageScroll);
      document.removeEventListener('touchmove', stopPageScroll);
    };
  }, []);

  return (
    <div className={backdropClassName ? `task-modal-backdrop ${backdropClassName}` : 'task-modal-backdrop'} role='dialog' aria-modal='true' aria-labelledby={titleId}>
      {decoration}
      <div ref={ref} className={className ? `task-modal ${className}` : 'task-modal'} {...dataAttributes}>
        {children}
      </div>
    </div>
  );
}
