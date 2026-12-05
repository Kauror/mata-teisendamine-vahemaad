import { notFound } from 'next/navigation';
import LogicRunner from '@/app/components/logic/LogicRunner';
import PreviewGate from '@/app/components/textbook/PreviewGate';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// The parent trying a child's Nuputamine round (parent session). Nothing is
// saved and no stars are given, and it works while the exercise is still
// hidden from the child.
export default async function ParentLogicPreviewPage({ params }: { params: Promise<{ child: string }> }) {
  const { child } = await params;
  if (child !== 'kirsi' && child !== 'kiur') notFound();
  return <PreviewGate><LogicRunner learner={child} preview /></PreviewGate>;
}
