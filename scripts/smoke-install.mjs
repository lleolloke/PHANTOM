#!/usr/bin/env node
/**
 * Clean-consumer installation check.
 *
 * Packs the current tree, installs the tarball into an empty temporary project,
 * and runs the built CLI. This catches packaging mistakes that unit tests miss:
 * missing dist files, a broken `bin` entry, or dependencies that were not
 * declared. Run with `npm run test:package`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

function resolveNpmCli() {
  if (process.env.npm_execpath) return process.env.npm_execpath;
  const nodeDir = path.dirname(process.execPath);
  const candidates = [
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

const npmCli = resolveNpmCli();

function npm(args, options = {}) {
  if (npmCli) {
    return execFileSync(process.execPath, [npmCli, ...args], options);
  }
  return execFileSync('npm', args, { shell: true, ...options });
}

function fail(message) {
  console.error(`smoke-install: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(repoRoot, 'dist', 'cli.js'))) {
  fail('dist/cli.js is missing; run "npm run build" first.');
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'phantom-consumer-'));

try {
  console.log('smoke-install: packing the current tree');
  npm(['pack', '--pack-destination', tempRoot, '--loglevel=error'], {
    cwd: repoRoot,
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  const tarballName = fs
    .readdirSync(tempRoot)
    .find((entry) => entry.endsWith('.tgz'));
  if (!tarballName) fail('npm pack did not produce a tarball.');
  const tarball = path.join(tempRoot, tarballName);

  const packageManifest = JSON.parse(
    execFileSync('tar', ['-xOf', tarball, 'package/package.json'], {
      encoding: 'utf8',
    }),
  );
  if (packageManifest.bin?.phantom !== 'dist/cli.js') {
    fail(`unexpected bin entry: ${JSON.stringify(packageManifest.bin)}`);
  }
  if (fs.existsSync(path.join(repoRoot, 'dist', 'cli.js.map'))) {
    fail('dist still contains source maps that reference unpublished src files.');
  }

  const consumer = path.join(tempRoot, 'consumer');
  fs.mkdirSync(consumer);
  fs.writeFileSync(
    path.join(consumer, 'package.json'),
    `${JSON.stringify(
      { name: 'phantom-consumer', version: '0.0.0', private: true },
      null,
      2,
    )}\n`,
    'utf8',
  );

  console.log('smoke-install: installing the tarball into an empty consumer');
  npm(
    ['install', tarball, '--no-audit', '--no-fund', '--loglevel=error'],
    { cwd: consumer, stdio: ['ignore', 'ignore', 'inherit'] },
  );

  const installedRoot = path.join(
    consumer,
    'node_modules',
    'phantom-static-analysis',
  );
  const installedCli = path.join(installedRoot, 'dist', 'cli.js');
  if (!fs.existsSync(installedCli)) {
    fail('installed package does not contain dist/cli.js.');
  }

  const version = execFileSync(process.execPath, [installedCli, '--version'], {
    encoding: 'utf8',
  }).trim();
  if (version !== packageManifest.version) {
    fail(`expected version ${packageManifest.version}, received ${version}`);
  }

  const examples = path.join(repoRoot, 'examples');
  const scan = spawnSync(
    process.execPath,
    [installedCli, 'scan', examples, '--format', 'json', '--fail-on', 'none'],
    { encoding: 'utf8' },
  );
  if (scan.status !== 0) {
    fail(`installed CLI exited ${scan.status}: ${scan.stderr}`);
  }

  const report = JSON.parse(scan.stdout);
  if (report.findings.length !== 0) {
    fail(`expected no findings in examples/, received ${report.findings.length}`);
  }
  if (report.handlers.length < 2) {
    fail(`expected at least 2 handlers in examples/, received ${report.handlers.length}`);
  }

  console.log(
    `smoke-install: PASS (phantom ${version}, ${report.handlers.length} handlers, 0 findings)`,
  );
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
