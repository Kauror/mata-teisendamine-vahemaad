import { Suspense } from 'react';
import PunktidDashboard from '@/app/components/punktid/PunktidDashboard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// The child's own Punktid page: their games, challenges, colour and the
// family scoreboard, always in their own seat.
export default function ChildPunktidPage() {
  return <Suspense><PunktidDashboard /></Suspense>;
}
