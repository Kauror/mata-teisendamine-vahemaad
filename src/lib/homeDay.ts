import { previousAppDate, todayDateString } from '@/lib/appDate';

// The /kiur and /kirsi documents are kept by the service worker as the offline
// shell, so the day-dependent bits rendered into them can be replayed on a
// later day. Each one is judged against today's Tallinn date on the device,
// not the day the document was rendered (audit 4.12 #16).

// "✓ Täna tehtud" counts belong to the day they were rendered for; on any
// other day they say nothing about today.
export function countsForToday(
  counts: Record<string, number>,
  renderedOn: string,
  today: string = todayDateString()
): Record<string, number> {
  return renderedOn === today ? counts : {};
}

// The "Eile" recap is about the day before today. A cached recap from an
// earlier visit is about some other day and must not open.
export function isRecapForYesterday(recapDate: string, today: string = todayDateString()): boolean {
  return recapDate === previousAppDate(today);
}
