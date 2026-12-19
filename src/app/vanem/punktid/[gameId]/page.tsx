import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import PunktidGame from '@/app/components/punktid/PunktidGame';
import PreviewGate from '@/app/components/textbook/PreviewGate';
import { GAME_ID_PATTERN } from '@/lib/punktid/api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// One Punktid game board (parent session; ?seat= says whose side).
export default async function PunktidGamePage({ params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  if (!GAME_ID_PATTERN.test(gameId)) notFound();
  return <PreviewGate><Suspense><PunktidGame gameId={gameId} /></Suspense></PreviewGate>;
}
