import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import db from '@/lib/db';
import { POST } from '@/app/api/client-errors/route';
import { CLIENT_ERROR_HOURLY_CAP, CLIENT_ERROR_LIMITS, clientErrorSummary, recordClientError } from '@/lib/server/clientErrors';

// Audit 19.12 C3: browser errors from the phones, kept 30 days, capped, cut
// to size and summed for the parent's Today view.

beforeEach(() => {
  db.exec('DELETE FROM client_errors;');
});

const rows = () => db.prepare('SELECT * FROM client_errors ORDER BY id').all() as Array<Record<string, unknown>>;

describe('recordClientError', () => {
  it('stores a cut-to-size error with the page path only', () => {
    const stored = recordClientError({
      message: 'm'.repeat(2000),
      stack: 's'.repeat(10_000),
      url: 'https://harjutaja.example/kiur/korrutusmang?token=secret#x',
      digest: 'd'.repeat(500),
      userAgent: 'u'.repeat(1000)
    }, new Date('2026-12-19T10:00:00Z'));
    expect(stored).toBe(true);
    const [row] = rows();
    expect(row).toMatchObject({ createdAt: '2026-12-19T10:00:00.000Z', url: '/kiur/korrutusmang' });
    expect(String(row.message)).toHaveLength(CLIENT_ERROR_LIMITS.message);
    expect(String(row.stack)).toHaveLength(CLIENT_ERROR_LIMITS.stack);
    expect(String(row.digest)).toHaveLength(CLIENT_ERROR_LIMITS.digest);
    expect(String(row.userAgent)).toHaveLength(CLIENT_ERROR_LIMITS.userAgent);
  });

  it('refuses an error without a message', () => {
    expect(recordClientError({ message: '   ' })).toBe(false);
    expect(recordClientError({ message: 42 })).toBe(false);
    expect(rows()).toEqual([]);
  });

  it('deletes rows older than 30 days on each write', () => {
    recordClientError({ message: 'old' }, new Date('2026-11-01T10:00:00Z'));
    recordClientError({ message: 'recent' }, new Date('2026-11-25T10:00:00Z'));
    recordClientError({ message: 'new' }, new Date('2026-12-19T10:00:00Z'));
    expect(rows().map((row) => row.message)).toEqual(['recent', 'new']);
  });

  it('drops a burst over the hourly cap', () => {
    const start = new Date('2026-12-19T10:00:00Z').getTime();
    for (let index = 0; index < CLIENT_ERROR_HOURLY_CAP + 10; index += 1) recordClientError({ message: `e${index}` }, new Date(start + index * 1000));
    expect(rows()).toHaveLength(CLIENT_ERROR_HOURLY_CAP);
    expect(recordClientError({ message: 'later' }, new Date(start + 2 * 3_600_000))).toBe(true);
  });
});

describe('clientErrorSummary', () => {
  it('counts the last 7 days and lists the newest first', () => {
    recordClientError({ message: 'eight days ago' }, new Date('2026-12-11T09:00:00Z'));
    recordClientError({ message: 'first', url: '/kiur' }, new Date('2026-12-15T09:00:00Z'));
    recordClientError({ message: 'second', url: '/kirsi' }, new Date('2026-12-18T09:00:00Z'));
    expect(clientErrorSummary(new Date('2026-12-19T10:00:00Z'))).toEqual({
      count: 2,
      latest: [
        { createdAt: '2026-12-18T09:00:00.000Z', message: 'second', url: '/kirsi' },
        { createdAt: '2026-12-15T09:00:00.000Z', message: 'first', url: '/kiur' }
      ]
    });
  });

  it('is empty when nothing broke', () => {
    expect(clientErrorSummary()).toEqual({ count: 0, latest: [] });
  });
});

describe('POST /api/client-errors', () => {
  const post = (body: string, headers: Record<string, string> = {}) => POST(new NextRequest('https://example.test/api/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'TestPhone', ...headers },
    body
  }));

  it('stores an error with the browser name', async () => {
    const response = await post(JSON.stringify({ message: 'boom', stack: 'at x', url: '/kiur', digest: 'd' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stored: true });
    expect(rows()[0]).toMatchObject({ message: 'boom', stack: 'at x', url: '/kiur', digest: 'd', userAgent: 'TestPhone' });
  });

  it('refuses a malformed or oversized body', async () => {
    expect((await post('not json')).status).toBe(400);
    expect((await post('[1]')).status).toBe(400);
    expect((await post(JSON.stringify({ message: 'x'.repeat(20_000) }))).status).toBe(400);
    expect(rows()).toEqual([]);
  });
});
