import db from '@/lib/db';

// Errors the phones' browsers hit (audit 19.12 C3): a page that crashed into
// the error page, or an uncaught error / unhandled promise. Stored in
// client_errors (migration 29) so the parent's Today view can say something
// broke. Each field is cut to a fixed size; rows older than 30 days are
// removed on every write; a burst is capped so a looping error cannot fill the
// database.

export const CLIENT_ERROR_RETENTION_DAYS = 30;
// At most this many rows in any hour; the rest of the burst is dropped.
export const CLIENT_ERROR_HOURLY_CAP = 60;
// And never more than this many rows in all.
export const CLIENT_ERROR_MAX_ROWS = 2000;

export const CLIENT_ERROR_LIMITS = { message: 500, stack: 4000, url: 300, digest: 100, userAgent: 300 } as const;

export type ClientErrorInput = { message?: unknown; stack?: unknown; url?: unknown; digest?: unknown; userAgent?: unknown };

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

// Only the path: a query string could carry anything, and the parent needs
// to know which page broke, not more.
function pagePath(value: unknown): string | null {
  const raw = text(value, 2000);
  if (!raw) return null;
  try {
    return new URL(raw, 'https://app.invalid').pathname.slice(0, CLIENT_ERROR_LIMITS.url);
  } catch {
    return null;
  }
}

const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

// Records one error. Returns false when it was not stored (no message, or the
// hourly cap is reached).
export function recordClientError(input: ClientErrorInput, now = new Date()): boolean {
  const message = text(input.message, CLIENT_ERROR_LIMITS.message);
  if (!message) return false;
  const createdAt = now.toISOString();
  return db.transaction(() => {
    db.prepare('DELETE FROM client_errors WHERE createdAt < ?').run(daysAgo(now, CLIENT_ERROR_RETENTION_DAYS));
    const lastHour = db.prepare('SELECT COUNT(*) AS count FROM client_errors WHERE createdAt >= ?').get(new Date(now.getTime() - 3_600_000).toISOString()) as { count: number };
    if (lastHour.count >= CLIENT_ERROR_HOURLY_CAP) return false;
    db.prepare('INSERT INTO client_errors (createdAt, message, stack, url, digest, userAgent) VALUES (?, ?, ?, ?, ?, ?)').run(
      createdAt,
      message,
      text(input.stack, CLIENT_ERROR_LIMITS.stack),
      pagePath(input.url),
      text(input.digest, CLIENT_ERROR_LIMITS.digest),
      text(input.userAgent, CLIENT_ERROR_LIMITS.userAgent)
    );
    db.prepare('DELETE FROM client_errors WHERE id NOT IN (SELECT id FROM client_errors ORDER BY id DESC LIMIT ?)').run(CLIENT_ERROR_MAX_ROWS);
    return true;
  })();
}

export type ClientErrorSummary = {
  count: number;
  latest: Array<{ createdAt: string; message: string; url: string | null }>;
};

// The last 7 days, for the parent: how many, and the newest few.
export function clientErrorSummary(now = new Date(), latestCount = 3): ClientErrorSummary {
  const since = daysAgo(now, 7);
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM client_errors WHERE createdAt >= ?').get(since) as { count: number };
  const latest = count
    ? db.prepare('SELECT createdAt, message, url FROM client_errors WHERE createdAt >= ? ORDER BY createdAt DESC, id DESC LIMIT ?').all(since, latestCount) as ClientErrorSummary['latest']
    : [];
  return { count, latest };
}
