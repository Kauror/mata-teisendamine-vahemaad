import Link from 'next/link';
import { preload } from 'react-dom';
import DailyTasksPanel from '@/app/components/DailyTasksPanel';
import NoticeBoard from '@/app/components/NoticeBoard';
import YesterdayPointsPopup from '@/app/components/YesterdayPointsPopup';
import ChildAvatarEasterEgg from '@/app/components/ChildAvatarEasterEgg';
import TodayExerciseGrid from '@/app/components/TodayExerciseGrid';
import ReservedHeight from '@/app/components/ReservedHeight';
import ChildTimetableSection from '@/app/components/ChildTimetableSection';
import SchoolAgenda from '@/app/components/SchoolAgenda';
import { TeamGoalLoader } from '@/app/components/TeamGoalCard';
import KaardimangTile from '@/app/components/kaardimang/KaardimangTile';
import PunktidFab from '@/app/components/punktid/PunktidFab';
import { KAARDIMANG_CHILD_ENABLED, KAARDIMANG_PAGES } from '@/lib/kaardimang/api';
import { ChildExerciseCard } from '@/lib/childExerciseCards';
import { CHILD_PAGE_DATA_PRELOAD, childPageDataPreloads } from '@/lib/childPageData';
import { getYesterdayPointsSummary } from '@/lib/dailyPointsSummary';
import { todayDateString } from '@/lib/appDate';
import { reserveStorageKey } from '@/lib/reservedHeight';
import type { Learner } from '@/lib/shared/types';
import { CHILD_PROFILES } from '@/lib/profiles';

type ChildProfile = {
  learner: Learner;
  name: string;
  avatar: string;
};

export default function ChildHomeDashboard({
  child,
  exercises,
  remediationHref,
  remediationCount,
  remediationReviewCount,
  loodusopetusHref,
  completedExerciseCounts
}: {
  child: ChildProfile;
  exercises: ChildExerciseCard[];
  remediationHref?: string;
  remediationCount?: number;
  remediationReviewCount?: number;
  loodusopetusHref?: string;
  completedExerciseCounts?: Record<string, number>;
}) {
  // The day the counts and the recap below are about. The service worker keeps
  // this document as the offline shell, so the client checks them against its
  // own today before showing them (audit 4.12 #16).
  const renderedOn = todayDateString();
  const yesterdayPoints = getYesterdayPointsSummary(child.learner, renderedOn);
  // Start the panel's and the notice board's reads while the JavaScript is
  // still loading; they pick the responses up after hydration. No data goes
  // into the (offline-cached) HTML — see childPageData.ts.
  for (const href of childPageDataPreloads(child.learner)) preload(href, CHILD_PAGE_DATA_PRELOAD);

  return (
    <main className='container child-home-page'>
      <YesterdayPointsPopup learner={child.learner} childName={child.name} summary={yesterdayPoints} />
      <section className='child-home-shell' data-accent={CHILD_PROFILES[child.learner].accent}>
        <Link className='child-home-back' href='/'>← Tagasi</Link>

        {/* Everything above the grid arrives after the document; the space it
            took last time is held from the first paint, so the grid does not
            move under a finger (audit 4.12 #19). */}
        <ReservedHeight storageKey={reserveStorageKey(child.learner)}>
          {/* Identity, points, shop/history and achievements are one card now, and
              the panel owns three of the four — so the header goes in as a slot
              rather than sitting above as its own block. */}
          <DailyTasksPanel
            learner={child.learner}
            identity={<ChildAvatarEasterEgg learner={child.learner} name={child.name} avatar={child.avatar} />}
            afterIdentity={<ChildTimetableSection learner={child.learner} />}
          />

          <SchoolAgenda learner={child.learner} />
        </ReservedHeight>

        <TodayExerciseGrid
          renderedOn={renderedOn}
          renderedDate={renderedOn}
          learner={child.learner}
          initialExercises={exercises}
          remediationHref={remediationHref}
          remediationCount={remediationCount}
          remediationReviewCount={remediationReviewCount}
          loodusopetusHref={loodusopetusHref}
          completedExerciseCounts={completedExerciseCounts ?? {}}
        />

        {/* Below the grid, so arriving late it never moves a tile under a finger. */}
        <TeamGoalLoader />

        {KAARDIMANG_CHILD_ENABLED ? <KaardimangTile learner={child.learner} href={child.learner === 'kiur' ? KAARDIMANG_PAGES.child : KAARDIMANG_PAGES.kirsi} /> : null}

        <NoticeBoard />
      </section>
      {/* Punktid: a small floating button, not a tile (KO 19.12). */}
      <PunktidFab learner={child.learner} />
    </main>
  );
}
