import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import PunktidGame from '@/app/components/punktid/PunktidGame';
import { GAME_ID_PATTERN } from '@/lib/punktid/api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// One Punktid game from the child's own seat.
export default async function ChildPunktidGamePage({ params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  if (!GAME_ID_PATTERN.test(gameId)) notFound();
  return <Suspense><PunktidGame gameId={gameId} /></Suspense>;
}
