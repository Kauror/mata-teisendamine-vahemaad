import type { NextConfig } from 'next';

const scriptSources = process.env.NODE_ENV === 'development'
  ? "'self' 'unsafe-inline' 'unsafe-eval'"
  : "'self' 'unsafe-inline'";

const securityHeaders = [
  { key: 'Content-Security-Policy', value: `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src ${scriptSources}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'` },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }
];

const nextConfig: NextConfig = {
  generateBuildId: async () => process.env.OFFLINE_BUILD_ID || null,
  // Phone notifications (src/lib/server/push): load web-push from node_modules
  // at run time instead of bundling it.
  serverExternalPackages: ['web-push'],
  // Browser e2e only (playwright.config.ts sets the switch; `next dev` only).
  // The e2e pages never reach the dev server's HMR socket (e2e/test.ts), so
  // they never ping it that a route is still open; by default a route nobody
  // pinged for a minute is thrown away and compiled again on its next request.
  // Keep everything compiled for the length of a run instead.
  ...(process.env.HARJUTAJA_E2E_DEV === '1' ? { onDemandEntries: { maxInactiveAge: 60 * 60 * 1000, pagesBufferLength: 500 } } : {}),
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        // Dynamic route handlers send no Cache-Control of their own, and the
        // API carries child data, the parent area and answer keys: never let a
        // browser, back/forward cache or proxy keep a copy. (The service
        // worker already skips /api/.)
        source: '/api/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store' }]
      },
      {
        // Kaardimäng maps and terrain (6.7 MB): public files get max-age=0 by
        // default, so every game start revalidated each one (audit 4.12). The
        // paths carry a data version, but files have been fixed in place
        // without a new version before, so not `immutable`: a day fresh, then
        // served at once while a week of background revalidation catches up.
        source: '/kaardimang/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }]
      },
      {
        // The service worker must never be served stale, so a new build is
        // always detected. Registration also uses updateViaCache: 'none'.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' }
        ]
      }
    ];
  }
};

export default nextConfig;
