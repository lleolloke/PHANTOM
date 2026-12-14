import { describe, expect, it } from 'vitest';
import { discoverSourceFiles } from '../src/core/discovery.js';
import { scanProject } from '../src/core/scan.js';
import {
  FIXED_CLOCK,
  fixturePath,
  makeTempProject,
  scanFixture,
} from './helpers.js';

describe('file discovery', () => {
  it('includes ts, tsx, js and jsx files and skips build/cache/generated directories', async () => {
    const files = await discoverSourceFiles(fixturePath('exclusions'));
    expect(files).toEqual(['src/App.tsx', 'src/Widget.jsx', 'src/legacy.js']);
  });

  it('honors additional exclude globs', async () => {
    const files = await discoverSourceFiles(fixturePath('exclusions'), {
      exclude: ['**/legacy.js'],
    });
    expect(files).toEqual(['src/App.tsx', 'src/Widget.jsx']);
  });

  it('does not analyze excluded files during a scan', async () => {
    const report = await scanFixture('exclusions');
    expect(report.files.map((file) => file.path)).toEqual([
      'src/App.tsx',
      'src/Widget.jsx',
      'src/legacy.js',
    ]);
    expect(report.findings).toHaveLength(0);
    expect(report.handlers).toHaveLength(2);
  });

  it('treats additional include globs as additive', async () => {
    const files = await discoverSourceFiles(fixturePath('exclusions'), {
      include: ['src/App.tsx'],
    });
    expect(files).toEqual(['src/App.tsx', 'src/Widget.jsx', 'src/legacy.js']);
  });

  it('rejects negated include patterns instead of silently scanning nothing', async () => {
    await expect(
      discoverSourceFiles(fixturePath('exclusions'), {
        include: ['!**/src/**'],
      }),
    ).rejects.toThrow(/negated patterns/);
  });

  it('never returns a path outside the scan root', async () => {
    for (const pattern of ['../**/*.tsx', '..\\**\\*.tsx', '/etc/**/*.ts']) {
      const files = await discoverSourceFiles(fixturePath('exclusions'), {
        include: [pattern],
      });
      for (const file of files) {
        expect(file).not.toMatch(/^(?:[A-Za-z]:[\\/]|\/)/);
        expect(file).not.toMatch(/(^|\/)\.\.(\/|$)/);
      }
    }
  });

  it('fails an empty scan instead of reporting a successful zero-file report', async () => {
    const project = makeTempProject({});
    try {
      await expect(
        scanProject({ root: project.root, clock: FIXED_CLOCK }),
      ).rejects.toThrow(/No source files found/);
    } finally {
      project.cleanup();
    }
  });
});
