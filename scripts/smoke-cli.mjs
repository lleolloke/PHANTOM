#!/usr/bin/env node
/**
 * Built-CLI smoke tests.
 *
 * Runs the compiled `dist/cli.js` as a real process and asserts the documented
 * exit codes. Kept separate from the Vitest suite because the other tests run
 * the TypeScript sources through tsx and would not catch a broken build output.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const cli = path.join(repoRoot, 'dist', 'cli.js');

function fail(message) {
  console.error(`smoke-cli: ${message}`);
  process.exit(1);
}

function run(args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expectExit(label, args, expected) {
  const result = run(args);
  if (result.status !== expected) {
    fail(
      `${label}: expected exit ${expected}, received ${result.status}\n` +
        `stdout: ${result.stdout}\nstderr: ${result.stderr}`,
    );
  }
  return result;
}

if (!fs.existsSync(cli)) {
  fail('dist/cli.js is missing; run "npm run build" first.');
}

expectExit('--help', ['--help'], 0).stdout.includes('Usage: phantom') ||
  fail('--help output does not contain "Usage: phantom".');

const version = expectExit('--version', ['--version'], 0).stdout.trim();
if (!/^\d+\.\d+\.\d+/.test(version)) {
  fail(`--version returned an unexpected value: ${version}`);
}

expectExit('missing path', ['scan'], 2);
expectExit('unknown command', ['frobnicate'], 2);
expectExit('unknown option', ['scan', 'examples', '--bogus'], 2);
expectExit('no command', [], 2);
expectExit('missing directory', ['scan', 'this-directory-does-not-exist'], 2);

const example = expectExit(
  'examples scan',
  ['scan', 'examples', '--format', 'json', '--fail-on', 'high'],
  0,
);
const exampleReport = JSON.parse(example.stdout);
if (exampleReport.findings.length !== 0) {
  fail(`examples scan produced ${exampleReport.findings.length} findings.`);
}
if (exampleReport.handlers.length < 2) {
  fail(`examples scan produced ${exampleReport.handlers.length} handlers.`);
}

const findings = expectExit(
  'findings exit code',
  [
    'scan',
    'test/fixtures/no-effect-handler',
    '--format',
    'json',
    '--fail-on',
    'low',
  ],
  1,
);
const findingsReport = JSON.parse(findings.stdout);
if (findingsReport.findings.length === 0) {
  fail('finding scan exited 1 without any findings.');
}

console.log(
  `smoke-cli: PASS (phantom ${version}, ${exampleReport.handlers.length} example handlers, exit codes 0/1/2)`,
);
