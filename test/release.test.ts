import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PROJECT_ROOT } from './helpers.js';

const PREFLIGHT = path.join(PROJECT_ROOT, 'scripts', 'release-preflight.mjs');
const WORKFLOW = path.join(PROJECT_ROOT, '.github', 'workflows', 'ci.yml');
const tempDirectories: string[] = [];

afterAll(() => {
  for (const directory of tempDirectories) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function writeManifest(manifest: Record<string, unknown>): string {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'phantom-preflight-'),
  );
  tempDirectories.push(directory);
  const file = path.join(directory, 'package.json');
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2), 'utf8');
  return file;
}

function runPreflight(manifest: string) {
  return spawnSync(
    process.execPath,
    [PREFLIGHT, '--manifest', manifest],
    {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
      timeout: 30_000,
    },
  );
}

describe('release preflight', () => {
  it('blocks placeholder repository and author metadata', () => {
    const manifest = writeManifest({
      author: 'PHANTOM contributors',
      repository: {
        type: 'git',
        url: 'git+https://github.com/your-org/phantom.git',
      },
      bugs: { url: 'https://github.com/your-org/phantom/issues' },
      homepage: 'https://github.com/your-org/phantom#readme',
    });

    const result = runPreflight(manifest);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('refusing to publish');
    expect(result.stderr).toContain('your-org');
  });

  it('blocks an author explicitly marked pending', () => {
    const manifest = writeManifest({
      author: 'PENDING: owner to supply public name',
      repository: {
        type: 'git',
        url: 'git+https://github.com/lleolloke/PHANTOM.git',
      },
      bugs: { url: 'https://github.com/lleolloke/PHANTOM/issues' },
      homepage: 'https://github.com/lleolloke/PHANTOM#readme',
    });

    const result = runPreflight(manifest);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('refusing to publish');
    expect(result.stderr).toContain('placeholder text');
  });

  it('passes when repository and author metadata are real', () => {
    const manifest = writeManifest({
      author: 'Jane Doe <jane@jane.dev>',
      repository: {
        type: 'git',
        url: 'git+https://github.com/jane-doe/phantom.git',
      },
      bugs: { url: 'https://github.com/jane-doe/phantom/issues' },
      homepage: 'https://github.com/jane-doe/phantom#readme',
    });

    const result = runPreflight(manifest);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ready for release');
  });

  it('blocks metadata with a missing author', () => {
    const manifest = writeManifest({
      repository: {
        type: 'git',
        url: 'https://github.com/jane-doe/phantom.git',
      },
      bugs: { url: 'https://github.com/jane-doe/phantom/issues' },
      homepage: 'https://github.com/jane-doe/phantom#readme',
    });

    const result = runPreflight(manifest);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('author is missing');
  });

  it('runs before npm publish', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(manifest.scripts.prepublishOnly).toContain(
      'scripts/release-preflight.mjs',
    );
  });
});

describe('CI workflow hardening', () => {
  const workflow = fs.readFileSync(WORKFLOW, 'utf8');

  it('pins every action to a full commit SHA', () => {
    const uses = [...workflow.matchAll(/uses:\s*(\S+)/g)].map(
      (match) => match[1] ?? '',
    );
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) {
      expect(action).toMatch(/^[^@]+@[0-9a-f]{40}$/);
    }
  });

  it('sets a job timeout and does not persist checkout credentials', () => {
    expect(workflow).toMatch(/timeout-minutes:\s*\d+/);
    expect(workflow).toContain('persist-credentials: false');
  });
});
