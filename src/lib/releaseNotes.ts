import type { ReleaseNote } from '@/content/releaseNotes';

const MONTHS = ['jaanuar', 'veebruar', 'märts', 'aprill', 'mai', 'juuni', 'juuli', 'august', 'september', 'oktoober', 'november', 'detsember'];

export type ReleaseMonth = {
  // 'YYYY.MM'
  key: string;
  label: string;
  notes: ReleaseNote[];
};

export type GroupedReleaseNotes = {
  // Shown one by one: this month's releases, and always the newest release.
  recent: ReleaseNote[];
  // Every earlier month folds into one accordion of its own, newest first.
  months: ReleaseMonth[];
};

function monthKey(version: string) {
  return version.slice(0, 7);
}

export function monthLabel(key: string) {
  const [year, month] = key.split('.');
  return `${MONTHS[Number(month) - 1] ?? month} ${year}`;
}

// '2026.12.05' -> '5. detsember 2026'
export function releaseDateLabel(version: string) {
  const [year, month, day] = version.split('.');
  return `${Number(day)}. ${MONTHS[Number(month) - 1] ?? month} ${year}`;
}

// `today` is the app's calendar date 'YYYY-MM-DD' (lib/appDate). When the month
// ends, its releases fold into a month accordion so the page stays short.
export function groupReleaseNotes(notes: ReleaseNote[], today: string): GroupedReleaseNotes {
  const sorted = [...notes].sort((a, b) => b.version.localeCompare(a.version));
  const thisMonth = today.slice(0, 7).replace('-', '.');
  const recent: ReleaseNote[] = [];
  const months: ReleaseMonth[] = [];
  sorted.forEach((note, index) => {
    const key = monthKey(note.version);
    if (index === 0 || key >= thisMonth) {
      recent.push(note);
      return;
    }
    const last = months[months.length - 1];
    if (last && last.key === key) last.notes.push(note);
    else months.push({ key, label: monthLabel(key), notes: [note] });
  });
  return { recent, months };
}
