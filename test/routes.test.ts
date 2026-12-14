import { beforeAll, describe, expect, it } from 'vitest';
import { matchApiRoute } from '../src/core/routes.js';
import type { ScanReport } from '../src/core/types.js';
import { scanFixture } from './helpers.js';

describe('Next.js route discovery', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('next-routes');
  });

  it('detects App Router API routes with exported HTTP methods', () => {
    expect(report.routes).toContainEqual({
      file: 'app/api/todos/route.ts',
      kind: 'app-api',
      route: '/api/todos',
      methods: ['GET', 'POST'],
    });
  });

  it('detects App Router pages and strips route groups', () => {
    expect(report.routes).toContainEqual({
      file: 'app/(marketing)/about/page.tsx',
      kind: 'app-page',
      route: '/about',
      methods: [],
    });
    expect(report.routes).toContainEqual({
      file: 'app/dashboard/page.tsx',
      kind: 'app-page',
      route: '/dashboard',
      methods: [],
    });
  });

  it('detects Pages Router API and page routes', () => {
    expect(report.routes).toContainEqual({
      file: 'pages/api/users/[id].ts',
      kind: 'pages-api',
      route: '/api/users/[id]',
      methods: [],
    });
    expect(report.routes).toContainEqual({
      file: 'pages/index.tsx',
      kind: 'pages-page',
      route: '/',
      methods: [],
    });
  });

  it('removes a trailing index segment from Pages Router API files', () => {
    expect(report.routes).toContainEqual({
      file: 'pages/api/todos/index.ts',
      kind: 'pages-api',
      route: '/api/todos',
      methods: [],
    });
  });

  it('links request effects to discovered API routes without exact-URL claims', () => {
    const effects = report.handlers.flatMap((handler) => handler.effects);
    expect(effects).toContainEqual(
      expect.objectContaining({
        kind: 'http',
        url: '/api/todos',
        matchedRoute: '/api/todos',
      }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({
        kind: 'http',
        url: '/api/users/7',
        matchedRoute: '/api/users/[id]',
      }),
    );
    expect(report.findings).toEqual([]);
  });
});

describe('API route matching', () => {
  const routes = [
    {
      file: 'pages/api/todos.ts',
      kind: 'pages-api' as const,
      route: '/api/todos',
      methods: [],
    },
    {
      file: 'app/api/users/[id]/route.ts',
      kind: 'app-api' as const,
      route: '/api/users/[id]',
      methods: ['GET'],
    },
  ];

  it('matches static and dynamic local paths', () => {
    expect(matchApiRoute('/api/todos', routes)?.route).toBe('/api/todos');
    expect(matchApiRoute('/api/todos?limit=5', routes)?.route).toBe('/api/todos');
    expect(matchApiRoute('/api/users/42', routes)?.route).toBe('/api/users/[id]');
  });

  it('never matches absolute URLs against local routes', () => {
    expect(
      matchApiRoute('https://external.example.com/api/todos', routes),
    ).toBeUndefined();
  });

  it('returns undefined when no route matches', () => {
    expect(matchApiRoute('/api/unknown', routes)).toBeUndefined();
  });
});
