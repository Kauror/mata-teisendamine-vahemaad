import { isLearner } from '@/lib/shared/types';
import { cookies } from 'next/headers';
import WrongDevice from '@/app/components/WrongDevice';
import { DEVICE_BINDING_COOKIE, verifyDeviceBindingToken } from '@/lib/auth/deviceBinding';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// A phone bound to one child lands here from the other child's pages
// (middleware -> redirectForBoundDevice).
export default async function WrongDevicePage({ searchParams }: { searchParams: Promise<{ laps?: string }> }) {
  const { laps } = await searchParams;
  const token = await verifyDeviceBindingToken((await cookies()).get(DEVICE_BINDING_COOKIE)?.value);
  const owner = isLearner(token?.binding) ? token.binding : null;
  const wanted = isLearner(laps) ? laps : null;
  return <WrongDevice owner={owner} wanted={wanted} />;
}
