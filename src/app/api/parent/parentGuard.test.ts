import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

// Review 10.12 PR 5: every /api/parent/* handler refuses a request without a
// parent session with the same 401 body, whatever module serves it (plain
// routes through withParent; textbook, Kaardimäng and Korrutusmäng through
// requireParentSession). Login and logout are the two that must work signed out.

vi.mock('@/lib/parentAuth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/parentAuth')>()),
  hasParentSession: async () => false
}));

const ROOT = path.resolve(__dirname);
const SIGNED_OUT_ROUTES = new Set(['login', 'logout']);
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
// Valid-looking path parameters, so no handler can answer 404 before it checks the session.
const PARAMS: Record<string, string> = {
  id: '1',
  courseId: 'loodusopetus-opik',
  unitId: 'unit-1',
  lessonId: 'lesson-1',
  roundId: 'km_00000000-0000-4000-8000-000000000000',
  sessionId: 'tt_00000000-0000-4000-8000-000000000000',
  gameId: 'pk_00000000-0000-4000-8000-000000000000'
};

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === 'route.ts' ? [full] : [];
  });
}

const routes = routeFiles(ROOT)
  .map((file) => ({ file, route: path.relative(ROOT, path.dirname(file)).split(path.sep).join('/') }))
  .filter(({ route }) => !SIGNED_OUT_ROUTES.has(route));

describe('every /api/parent route without a parent session', () => {
  it('finds the routes', () => {
    expect(routes.length).toBeGreaterThan(60);
  });

  it.each(routes.map(({ file, route }) => [route, file]))('/api/parent/%s answers 401 parent_auth_required', async (route, file) => {
    const routeModule = await import(/* @vite-ignore */ file) as Record<string, unknown>;
    const handlers = METHODS.filter((method) => typeof routeModule[method] === 'function');
    expect(handlers.length).toBeGreaterThan(0);
    const params: Record<string, string> = {};
    for (const match of route.matchAll(/\[(\w+)\]/g)) params[match[1]] = PARAMS[match[1]];
    for (const method of handlers) {
      const url = `https://example.test/api/parent/${route.replace(/\[(\w+)\]/g, (_, name: string) => PARAMS[name])}?player=kaur&learner=kiur`;
      const request = new NextRequest(url, method === 'GET' || method === 'DELETE'
        ? { method }
        : { method, headers: { 'content-type': 'application/json' }, body: '{}' });
      const handler = routeModule[method] as (req: NextRequest, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
      const response = await handler(request, { params: Promise.resolve(params) });
      expect(response.status, `${method} /api/parent/${route}`).toBe(401);
      expect(await response.json(), `${method} /api/parent/${route}`).toEqual({ code: 'parent_auth_required', message: 'Vanema sisselogimine on vajalik.' });
    }
  });
});
