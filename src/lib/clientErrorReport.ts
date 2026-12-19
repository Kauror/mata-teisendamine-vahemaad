// Sends a browser error to POST /api/client-errors (audit 19.12 C3), so the
// parent sees on Today that something broke on a phone. Fire and forget: it
// never throws, sends each distinct message once and at most a few per page
// load, so a looping error cannot flood the server.

export const CLIENT_ERROR_ENDPOINT = '/api/client-errors';
export const MAX_REPORTS_PER_PAGE_LOAD = 5;

const sent = new Set<string>();

export type ClientErrorReport = { message?: unknown; stack?: unknown; digest?: unknown };

function asText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value.slice(0, max);
}

// The message and stack of whatever was thrown or rejected.
export function describeThrown(value: unknown): { message: string; stack?: string } {
  if (value instanceof Error) return { message: value.message || value.name, stack: value.stack };
  if (typeof value === 'string') return { message: value };
  try {
    return { message: JSON.stringify(value) ?? String(value) };
  } catch {
    return { message: String(value) };
  }
}

export function reportClientError(report: ClientErrorReport, send: typeof fetch | undefined = typeof fetch === 'function' ? fetch : undefined): boolean {
  try {
    const message = asText(report.message, 500);
    if (!message || !send || typeof window === 'undefined') return false;
    if (sent.size >= MAX_REPORTS_PER_PAGE_LOAD || sent.has(message)) return false;
    sent.add(message);
    const body = JSON.stringify({
      message,
      stack: asText(report.stack, 4000),
      digest: asText(report.digest, 100),
      url: window.location?.pathname
    });
    void send(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true, credentials: 'same-origin' })
      .catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

export function resetClientErrorReportsForTests() {
  sent.clear();
}
