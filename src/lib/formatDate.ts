// Dates as the app writes them in Estonian. Safe for client and server code.

// '2026-12-10' → '10.12.2026' (a calendar date, no time zone involved).
export function calendarDateEt(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year}`;
}

const LOCAL_STYLES = {
  numeric: { day: 'numeric', month: 'numeric', year: 'numeric' },
  dayMonth: { day: 'numeric', month: 'long' }
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

// A stored timestamp as the device shows it: '10.12.2026' or '10. detsember'.
export function localDateEt(iso: string, style: keyof typeof LOCAL_STYLES = 'numeric'): string {
  try {
    return new Date(iso).toLocaleDateString('et-EE', LOCAL_STYLES[style]);
  } catch {
    return iso.slice(0, 10);
  }
}
