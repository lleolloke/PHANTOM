import path from 'node:path';
import fg from 'fast-glob';
import { PhantomError } from './errors.js';

/** Source extensions PHANTOM understands. */
export const DEFAULT_INCLUDE = ['**/*.{ts,tsx,js,jsx}'];

/**
 * Directories and generated artifacts that are never analyzed.
 * Paths are matched relative to the scanned project root.
 */
export const DEFAULT_EXCLUDE = [
  '**/node_modules/**',
  '**/dist/**',
  '**/build/**',
  '**/out/**',
  '**/output/**',
  '**/.next/**',
  '**/.nuxt/**',
  '**/.svelte-kit/**',
  '**/.output/**',
  '**/.vercel/**',
  '**/.turbo/**',
  '**/.cache/**',
  '**/.parcel-cache/**',
  '**/coverage/**',
  '**/.git/**',
  '**/vendor/**',
  '**/tmp/**',
  '**/temp/**',
  '**/__generated__/**',
  '**/generated/**',
  '**/*.d.ts',
  '**/*.min.js',
  '**/*.min.ts',
  '**/*.generated.*',
  '**/*.gen.*',
  '**/*.tsbuildinfo',
];

export interface DiscoveryOptions {
  include?: string[];
  exclude?: string[];
}

/**
 * Leading `!` is glob negation, which would silently filter the built-in
 * include pattern. It is rejected rather than accepted as an accidental way to
 * turn an include into an exclude.
 */
function rejectNegatedIncludes(patterns: string[], option: string): void {
  const negated = patterns.find((pattern) => pattern.trim().startsWith('!'));
  if (negated) {
    throw new PhantomError(
      `${option} does not support negated patterns ("${negated}"). Use --exclude to remove files.`,
    );
  }
}

/**
 * Confirms a discovered path is inside the scan root using a real relative-path
 * check, not a string prefix test.
 */
function isContained(root: string, entry: string): boolean {
  if (path.isAbsolute(entry)) return false;
  if (entry.split('/').some((segment) => segment === '..')) return false;

  const relative = path.relative(root, path.resolve(root, entry));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Finds candidate source files. Returns POSIX-style paths relative to `root`,
 * sorted for deterministic reports.
 */
export async function discoverSourceFiles(
  root: string,
  options: DiscoveryOptions = {},
): Promise<string[]> {
  const include = options.include ?? [];
  rejectNegatedIncludes(include, '--include');

  const resolvedRoot = path.resolve(root);
  const patterns = [...DEFAULT_INCLUDE, ...include];
  const ignore = [...DEFAULT_EXCLUDE, ...(options.exclude ?? [])];

  let entries: string[];
  try {
    entries = await fg(patterns, {
      cwd: resolvedRoot,
      ignore,
      onlyFiles: true,
      absolute: false,
      dot: false,
      followSymbolicLinks: false,
      unique: true,
      // Permission and filesystem errors must surface instead of producing a
      // silently partial scan.
      suppressErrors: false,
    });
  } catch (error) {
    throw new PhantomError(
      `Unable to enumerate source files under ${resolvedRoot}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  return entries
    .map((entry) => entry.replaceAll('\\', '/'))
    .filter((entry) => isContained(resolvedRoot, entry))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
