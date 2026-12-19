import { Suspense } from 'react';
import PunktidDashboard from '@/app/components/punktid/PunktidDashboard';
import PreviewGate from '@/app/components/textbook/PreviewGate';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Punktid (Dots), parent-only while it is tested: the parent area can sit in
// any of the four seats (?seat=). The children see nothing yet.
export default async function PunktidPage() {
  return <PreviewGate><Suspense><PunktidDashboard /></Suspense></PreviewGate>;
}
