'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RELEASE_NOTES, type ReleaseNote } from '@/content/releaseNotes';
import { todayDateString } from '@/lib/appDate';
import { groupReleaseNotes, releaseDateLabel } from '@/lib/releaseNotes';
import { APP_VERSION } from '@/lib/shared/types';

function Release({ note, open }: { note: ReleaseNote; open: boolean }) {
  return (
    <details className='release' open={open}>
      <summary>
        <span className='release-date'>{releaseDateLabel(note.version)}</span>
        <span className='release-version'>v{note.version}</span>
      </summary>
      <ul className='release-changes'>
        {note.changes.map((change) => <li key={change}>{change}</li>)}
      </ul>
    </details>
  );
}

export default function ReleaseNotesPage() {
  // The month boundary is read on the phone, not at build time, so last month
  // folds away on the 1st even without a new release.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(todayDateString()), []);
  const { recent, months } = groupReleaseNotes(RELEASE_NOTES, today ?? RELEASE_NOTES[0].version.replace(/\./g, '-'));

  return (
    <main className='container release-page'>
      <div className='release-top'>
        <Link className='subject-back-button' href='/'>← Esilehele</Link>
        <h1>Uuendused</h1>
      </div>
      <p className='release-current'>Praegune versioon v{APP_VERSION}</p>
      <div className='release-list'>
        {recent.map((note, index) => <Release key={note.version} note={note} open={index === 0} />)}
        {months.map((month) => (
          <details key={month.key} className='release-month'>
            <summary>
              <span className='release-date'>{month.label}</span>
              <span className='release-version'>{month.notes.length} {month.notes.length === 1 ? 'uuendus' : 'uuendust'}</span>
            </summary>
            <div className='release-list'>
              {month.notes.map((note) => <Release key={note.version} note={note} open={false} />)}
            </div>
          </details>
        ))}
      </div>
    </main>
  );
}
