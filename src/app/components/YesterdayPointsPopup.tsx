'use client';

import { useEffect, useState } from 'react';
import Celebration from '@/app/components/Celebration';
import { usePeekMode } from '@/app/components/usePeekMode';
import { formatStars } from '@/lib/formatStars';
import { isRecapForYesterday } from '@/lib/homeDay';
import { mayRecordSeenMarker } from '@/lib/peekMode';
import type { Learner } from '@/lib/shared/types';
import type { YesterdayPointsSummary } from '@/lib/dailyPointsSummary';
import { Modal } from '@/app/components/Modal';

// Shows a friendly recap of yesterday's earned stars the first time the child
// opens their page on a given day. The "seen" marker is keyed by the recap date,
// so it appears once per day and naturally resets the next day.
export default function YesterdayPointsPopup({
  learner,
  childName,
  summary
}: {
  learner: Learner;
  childName: string;
  summary: YesterdayPointsSummary;
}) {
  const [open, setOpen] = useState(false);
  const peekMode = usePeekMode();

  const storageKey = `harjutaja:points-recap:${learner}`;

  useEffect(() => {
    // An offline launch can replay a document rendered on an earlier day; its
    // recap is not about yesterday any more (audit 4.12 #16).
    if (!isRecapForYesterday(summary.date)) return;
    // Holiday mode: a missed weekend, holiday or freeze-covered day is no
    // reason to greet the child with a sad face.
    if (!summary.hasEarnings && summary.quietMiss) return;
    try {
      if (window.localStorage.getItem(storageKey) === summary.date) return;
    } catch {
      // localStorage unavailable (private mode) — just show the recap.
    }
    setOpen(true);
  }, [storageKey, summary.date, summary.hasEarnings, summary.quietMiss]);

  const close = () => {
    // A peeking parent closes the recap without spending it, so the child still
    // gets it the next time they open their page.
    if (mayRecordSeenMarker(peekMode)) {
      try {
        window.localStorage.setItem(storageKey, summary.date);
      } catch {
        // Ignore storage failures; closing still works for this visit.
      }
    }
    setOpen(false);
  };

  if (!open) return null;

  return (
    // Only celebrate an actual haul — the "no stars" and "did not practise"
    // branches below stay quiet.
    <Modal titleId='points-recap-title' onClose={close} className='points-recap' decoration={summary.hasEarnings ? <Celebration /> : null}>
      {summary.hasEarnings ? (
        <>
          <span className='points-recap-emoji' aria-hidden>🎉</span>
          <h2 id='points-recap-title'>Eile</h2>
          <strong className='points-recap-total'>+{formatStars(summary.total)} ⭐</strong>
          <ul className='points-recap-list'>
            {summary.breakdown.map((item) => (
              <li key={item.key} className='points-recap-row'>
                <span className='points-recap-label'><span aria-hidden>{item.emoji}</span> {item.label}</span>
                <span className='points-recap-amount'>+{formatStars(item.amount)} ⭐</span>
              </li>
            ))}
          </ul>
          <button type='button' className='next-button' onClick={close}>Tubli, {childName}!</button>
        </>
      ) : summary.practicedYesterday ? (
        <>
          <span className='points-recap-emoji' aria-hidden>😐</span>
          <h2 id='points-recap-title'>Eile tähti ei tulnud</h2>
          <button type='button' className='next-button' onClick={close}>Lähme harjutama</button>
        </>
      ) : (
        <>
          <span className='points-recap-emoji' aria-hidden>😔</span>
          <h2 id='points-recap-title'>Eile jäi harjutamata</h2>
          <button type='button' className='next-button' onClick={close}>Lähme harjutama</button>
        </>
      )}
    </Modal>
  );
}
