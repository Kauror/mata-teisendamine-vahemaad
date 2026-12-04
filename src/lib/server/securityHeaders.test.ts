import { describe, expect, it } from 'vitest';
import nextConfig from '../../../next.config';

describe('production response security headers', () => {
  it('sets anti-framing, MIME, referrer, permission and transport policies', async () => {
    const rules = await nextConfig.headers!();
    const headers = new Map(rules.find((rule) => rule.source === '/:path*')?.headers.map((header) => [header.key, header.value]));
    expect(headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(headers.get('Content-Security-Policy')).toContain("worker-src 'self' blob:");
    expect(headers.get('Content-Security-Policy')).not.toContain("'unsafe-eval'");
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBeTruthy();
    expect(headers.get('Permissions-Policy')).toBeTruthy();
    expect(headers.get('Strict-Transport-Security')).toContain('max-age=31536000');
  });
});

describe('API response caching (SEC-06)', () => {
  it('marks every API response no-store, so child data and answer keys are never kept by a browser or proxy cache', async () => {
    const rules = await nextConfig.headers!();
    const api = rules.find((rule) => rule.source === '/api/:path*');
    expect(api?.headers).toContainEqual({ key: 'Cache-Control', value: 'no-store' });
  });
});

describe('Kaardimäng map files (audit 4.12)', () => {
  it('are cached for a day and revalidated in the background, never immutable', async () => {
    const rules = await nextConfig.headers!();
    const maps = rules.find((rule) => rule.source === '/kaardimang/:path*');
    const value = maps?.headers.find((header) => header.key === 'Cache-Control')?.value ?? '';
    expect(value).toContain('max-age=86400');
    expect(value).toContain('stale-while-revalidate');
    expect(value).not.toContain('immutable');
    // The API and the service worker keep their own, stricter rules.
    expect(rules.find((rule) => rule.source === '/sw.js')?.headers).toContainEqual({ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' });
  });
});
