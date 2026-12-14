import type { SourceFile } from 'ts-morph';
import type { RouteInfo, RouteKind } from './types.js';

const SOURCE_EXTENSION = /\.(?:tsx?|jsx?)$/;
const APP_ENTRY = /^(page|route)\.(?:tsx?|jsx?)$/;
const HTTP_METHODS = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

function isRouteGroup(segment: string): boolean {
  return /^\(.+\)$/.test(segment);
}

function withLeadingSlash(segments: string[]): string {
  const filtered = segments.filter((segment) => segment.length > 0);
  return `/${filtered.join('/')}`;
}

function stripExtension(fileName: string): string {
  return fileName.replace(SOURCE_EXTENSION, '');
}

function readExportedHttpMethods(sourceFile: SourceFile): string[] {
  const methods = new Set<string>();

  for (const declaration of sourceFile.getFunctions()) {
    const name = declaration.getName();
    if (name && HTTP_METHODS.has(name) && declaration.isExported()) {
      methods.add(name);
    }
  }

  for (const statement of sourceFile.getVariableStatements()) {
    if (!statement.isExported()) continue;
    for (const declaration of statement.getDeclarations()) {
      const name = declaration.getName();
      if (HTTP_METHODS.has(name)) methods.add(name);
    }
  }

  return [...methods].sort();
}

/**
 * Detects Next.js App Router and Pages Router entry files using path
 * conventions. This is intentionally a filesystem heuristic and does not read
 * next.config.
 */
export function detectRoute(
  relativePath: string,
  sourceFile?: SourceFile,
): RouteInfo | undefined {
  const segments = relativePath.split('/');
  const fileName = segments.at(-1) ?? '';

  const appIndex = segments.lastIndexOf('app');
  const pagesIndex = segments.lastIndexOf('pages');

  if (APP_ENTRY.test(fileName) && appIndex >= 0) {
    const routeSegments = segments
      .slice(appIndex + 1, -1)
      .filter((segment) => !isRouteGroup(segment));
    const kind: RouteKind = fileName.startsWith('route.') ? 'app-api' : 'app-page';
    return {
      file: relativePath,
      kind,
      route: withLeadingSlash(routeSegments),
      methods:
        kind === 'app-api' && sourceFile ? readExportedHttpMethods(sourceFile) : [],
    };
  }

  if (pagesIndex >= 0 && pagesIndex < segments.length - 1) {
    const tail = segments.slice(pagesIndex + 1);
    const entry = tail.at(-1) ?? '';
    const baseName = stripExtension(entry);

    if (!SOURCE_EXTENSION.test(entry)) return undefined;
    if (baseName.startsWith('_')) return undefined;

    const routeSegments = tail.map(stripExtension);
    if (routeSegments.at(-1) === 'index') routeSegments.pop();
    return {
      file: relativePath,
      kind: tail[0] === 'api' ? 'pages-api' : 'pages-page',
      route: withLeadingSlash(routeSegments),
      methods: [],
    };
  }

  return undefined;
}

function normalizeUrl(url: string): string {
  let path = url.trim();

  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      // Fall through with the raw value; matching will simply fail.
    }
  }

  path = path.split('?')[0]?.split('#')[0] ?? path;
  if (!path.startsWith('/')) path = `/${path}`;
  return path;
}

function matchesPattern(urlSegments: string[], routeSegments: string[]): boolean {
  let urlIndex = 0;

  for (const routeSegment of routeSegments) {
    if (routeSegment.startsWith('[...') || routeSegment === '*') return true;
    if (urlIndex >= urlSegments.length) return false;

    const urlSegment = urlSegments[urlIndex] ?? '';
    if (urlSegment === '*') {
      urlIndex += 1;
      continue;
    }
    if (routeSegment.startsWith('[') || routeSegment.startsWith(':')) {
      urlIndex += 1;
      continue;
    }
    if (routeSegment !== urlSegment) return false;
    urlIndex += 1;
  }

  return urlIndex === urlSegments.length;
}

function specificity(route: RouteInfo): number {
  return route.route
    .split('/')
    .filter(Boolean)
    .filter(
      (segment) =>
        !segment.startsWith('[') && !segment.startsWith(':') && segment !== '*',
    ).length;
}

/**
 * Finds the most specific discovered API route matching a request URL.
 * Dynamic segments are compared structurally, not executed.
 */
export function matchApiRoute(
  url: string,
  routes: RouteInfo[],
): RouteInfo | undefined {
  // Only relative request URLs are compared with local route files. An
  // absolute URL may target a different origin entirely.
  if (/^https?:\/\//i.test(url.trim())) return undefined;

  const urlSegments = normalizeUrl(url).split('/').filter(Boolean);
  const candidates = routes
    .filter((route) => route.kind === 'app-api' || route.kind === 'pages-api')
    .filter((route) =>
      matchesPattern(
        urlSegments,
        route.route.split('/').filter(Boolean),
      ),
    )
    .sort((a, b) => specificity(b) - specificity(a));

  return candidates[0];
}
