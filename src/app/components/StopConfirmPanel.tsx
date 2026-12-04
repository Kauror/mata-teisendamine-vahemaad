'use client';

import Link from 'next/link';
import { useRevealStopConfirm } from '@/app/components/useRevealStopConfirm';

// The "leave this run?" panel every runner shows in place of its stop button
// (audit 4.12 P3: it was copied into six pages). Rendered only while the
// child is asked; `reveal` scrolls it into view and focuses "continue" for
// the runners whose panel can open below the fold.
export function StopConfirmPanel({ titleId, question, continueLabel, confirmLabel, href, onConfirm, onContinue, reveal = false }: {
  titleId: string;
  question: string;
  continueLabel: string;
  confirmLabel: string;
  // Leaving is a link to href, or a button running onConfirm.
  href?: string;
  onConfirm?: () => void;
  onContinue: () => void;
  reveal?: boolean;
}) {
  const ref = useRevealStopConfirm(reveal);
  return (
    <div ref={ref} className='stop-confirm-panel' role='alertdialog' aria-labelledby={titleId}>
      <p id={titleId}>{question}</p>
      <div className='stop-confirm-actions'>
        <button type='button' className='stop-cancel-button' onClick={onContinue}>{continueLabel}</button>
        {href !== undefined
          ? <Link className='stop-confirm-button' href={href}>{confirmLabel}</Link>
          : <button type='button' className='stop-confirm-button' onClick={onConfirm}>{confirmLabel}</button>}
      </div>
    </div>
  );
}
