import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { VERSION } from '../src/version.js';
import { PROJECT_ROOT, fixturePath } from './helpers.js';

const CLI_PATH = path.join(PROJECT_ROOT, 'src', 'cli.ts');
const tempDirectories: string[] = [];

interface CliResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runCli(args: string[]): CliResult {
  const result = spawnSync(process.execPath, ['--import', 'tsx', CLI_PATH, ...args], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    timeout: 60_000,
  });
  return {
    status: result.status,
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
  };
}

afterAll(() => {
  for (const directory of tempDirectories) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe('CLI: phantom scan', () => {
  it('prints a JSON report when --format json is used', () => {
    const result = runCli([
      'scan',
      fixturePath('connected-fetch'),
      '--format',
      'json',
      '--fail-on',
      'none',
    ]);

    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout) as {
      findings: unknown[];
      handlers: Array<{ status: string }>;
    };
    expect(report.findings).toEqual([]);
    expect(report.handlers[0]?.status).toBe('connected');
  });

  it('exits 1 on high-confidence findings by default and 0 with --fail-on none', () => {
    const failing = runCli(['scan', fixturePath('empty-handler')]);
    expect(failing.status).toBe(1);
    expect(failing.stderr).toContain('failing because findings');

    const allowed = runCli([
      'scan',
      fixturePath('empty-handler'),
      '--fail-on',
      'none',
    ]);
    expect(allowed.status).toBe(0);
  });

  it('writes a JSON report file when --json is provided', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phantom-cli-'));
    tempDirectories.push(directory);
    const target = path.join(directory, 'report.json');

    const result = runCli([
      'scan',
      fixturePath('unused-helper'),
      '--json',
      target,
      '--fail-on',
      'none',
    ]);

    expect(result.status).toBe(0);
    expect(fs.existsSync(target)).toBe(true);
    const report = JSON.parse(fs.readFileSync(target, 'utf8')) as {
      findings: unknown[];
    };
    expect(report.findings).toHaveLength(2);
    expect(result.stdout).toContain('JSON report written to');
  });

  it('writes a redacted JSON report file', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phantom-cli-'));
    tempDirectories.push(directory);
    const target = path.join(directory, 'report.json');

    const result = runCli([
      'scan',
      fixturePath('sensitive-handlers'),
      '--json',
      target,
      '--format',
      'json',
      '--fail-on',
      'none',
    ]);

    expect(result.status).toBe(0);
    const contents = fs.readFileSync(target, 'utf8');
    // Deliberately fake values from the sensitive-handlers fixture.
    for (const secret of [
      'sk-live-SUPERSECRET-1234567890',
      'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',
      'hunter2',
      'escapedsecret',
      'cookiesecret123',
      'setcookiesecret456',
      'xauthsecret789',
      'secretbody',
    ]) {
      expect(contents).not.toContain(secret);
      expect(result.stdout).not.toContain(secret);
    }
    expect(contents).toContain('[REDACTED]');
  });

  it('prints the readable summary by default', () => {
    const result = runCli([
      'scan',
      fixturePath('valid-buttons'),
      '--fail-on',
      'none',
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('PHANTOM');
    expect(result.stdout).toContain('Handlers');
    expect(result.stdout).toContain('Static analysis only');
  });

  it('returns exit code 2 for an invalid project directory', () => {
    const result = runCli(['scan', fixturePath('missing-project')]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Project directory not found');
  });

  it('validates --format and --fail-on choices', () => {
    const badFormat = runCli([
      'scan',
      fixturePath('connected-fetch'),
      '--format',
      'xml',
    ]);
    expect(badFormat.status).toBe(2);
    expect(badFormat.stderr).toContain('Invalid format');

    const badLevel = runCli([
      'scan',
      fixturePath('connected-fetch'),
      '--fail-on',
      'sometimes',
    ]);
    expect(badLevel.status).toBe(2);
    expect(badLevel.stderr).toContain('Invalid fail-on level');
  });

  it('keeps exit code 0 for a completed scan below the threshold', () => {
    const result = runCli([
      'scan',
      fixturePath('unused-helper'),
      '--fail-on',
      'high',
    ]);
    expect(result.status).toBe(0);
  });

  it('rejects negated --include patterns with exit code 2', () => {
    const result = runCli([
      'scan',
      fixturePath('connected-fetch'),
      '--include',
      '!**/src/**',
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('does not support negated patterns');
  });

  it('exits 2 instead of reporting a successful zero-file scan', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phantom-empty-'));
    tempDirectories.push(directory);

    const result = runCli(['scan', directory]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('No source files found');
  });
});

describe('CLI: output stream handling', () => {
  it('exits cleanly when stdout is closed early', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phantom-pipe-'));
    tempDirectories.push(directory);
    const buttons = Array.from(
      { length: 400 },
      (_value, index) => `      <button onClick={() => {}}>B${index}</button>`,
    ).join('\n');
    fs.writeFileSync(
      path.join(directory, 'App.tsx'),
      `export function App() {\n  return (\n    <div>\n${buttons}\n    </div>\n  );\n}\n`,
      'utf8',
    );

    const child = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        CLI_PATH,
        'scan',
        directory,
        '--format',
        'json',
        '--fail-on',
        'none',
      ],
      {
        cwd: PROJECT_ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.stdout.on('error', () => {});
    child.stdout.once('data', () => {
      child.stdout.destroy();
    });

    const status = await new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('CLI did not exit after stdout was closed'));
      }, 60_000);
      child.on('error', reject);
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });

    expect(stderr).not.toContain('EPIPE');
    expect(status).toBe(0);
  });
});

describe('CLI: usage errors and help', () => {
  it('prints help and exits 0', () => {
    const result = runCli(['--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: phantom');
    expect(result.stdout).toContain('scan');
  });

  it('prints the version and exits 0', () => {
    const result = runCli(['--version']);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(VERSION);
  });

  it('exits 2 when the scan path is missing', () => {
    const result = runCli(['scan']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("missing required argument 'path'");
  });

  it('exits 2 for an unknown command', () => {
    const result = runCli(['frobnicate']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("unknown command 'frobnicate'");
  });

  it('exits 2 for an unknown option', () => {
    const result = runCli(['scan', fixturePath('valid-buttons'), '--bogus']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("unknown option '--bogus'");
  });

  it('exits 2 when no command is provided', () => {
    const result = runCli([]);
    expect(result.status).toBe(2);
  });
});
