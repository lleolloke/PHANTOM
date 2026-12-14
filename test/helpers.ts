import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanProject } from '../src/core/scan.js';
import type { ScanReport } from '../src/core/types.js';

export const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

export const FIXED_CLOCK = (): Date => new Date('2026-01-01T00:00:00.000Z');

export function fixturePath(name: string): string {
  return path.join(PROJECT_ROOT, 'test', 'fixtures', name);
}

export async function scanFixture(name: string): Promise<ScanReport> {
  return scanProject({ root: fixturePath(name), clock: FIXED_CLOCK });
}

export interface TempProject {
  root: string;
  cleanup: () => void;
}

/**
 * Writes a throwaway project to the OS temp directory. Used for adversarial
 * inputs (huge lines, control characters) that do not belong in a checked-in
 * fixture.
 */
export function makeTempProject(files: Record<string, string>): TempProject {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'phantom-test-'));
  for (const [relativePath, contents] of Object.entries(files)) {
    const absolutePath = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
    fs.writeFileSync(absolutePath, contents, 'utf8');
  }
  return {
    root,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
