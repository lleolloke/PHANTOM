#!/usr/bin/env node
/**
 * Release preflight.
 *
 * Blocks publication while package metadata still contains placeholder
 * repository URLs or a generic author. The project owner supplies the real
 * values; this script deliberately does not guess or generate them.
 *
 * Usage:
 *   node scripts/release-preflight.mjs [--manifest <path>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLACEHOLDER_PATTERNS = [
  /your-org/i,
  /example\.com/i,
  /\bTODO\b/,
  /\bREPLACE[_ -]?ME\b/i,
  /\bchangeme\b/i,
  /\bPENDING\b/i,
];

const PLACEHOLDER_AUTHORS = new Set([
  '',
  'PHANTOM contributors',
  'PENDING: owner to supply public name',
  'Your Name',
  'TODO',
]);

export function findPlaceholderIssues(manifest) {
  const issues = [];
  const fields = {
    author: manifest.author,
    'repository.url': manifest.repository?.url,
    'bugs.url': manifest.bugs?.url,
    homepage: manifest.homepage,
  };

  for (const [field, value] of Object.entries(fields)) {
    if (typeof value !== 'string' || value.trim() === '') {
      issues.push(`${field} is missing`);
      continue;
    }
    for (const pattern of PLACEHOLDER_PATTERNS) {
      if (pattern.test(value)) {
        issues.push(`${field} contains placeholder text: ${value}`);
        break;
      }
    }
  }

  if (
    typeof manifest.author === 'string' &&
    PLACEHOLDER_AUTHORS.has(manifest.author.trim())
  ) {
    issues.push(`author is a placeholder: ${manifest.author}`);
  }

  return issues;
}

function parseManifestPath(argv) {
  const index = argv.indexOf('--manifest');
  if (index === -1) {
    return path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      'package.json',
    );
  }
  const value = argv[index + 1];
  if (!value) {
    console.error('release-preflight: --manifest requires a path');
    process.exit(2);
  }
  return path.resolve(value);
}

function main() {
  const manifestPath = parseManifestPath(process.argv);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    console.error(
      `release-preflight: unable to read ${manifestPath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    process.exit(2);
  }

  const issues = findPlaceholderIssues(manifest);
  if (issues.length > 0) {
    console.error('release-preflight: refusing to publish:');
    for (const issue of issues) console.error(`  - ${issue}`);
    console.error(
      'Replace placeholder repository and author metadata before publishing.',
    );
    process.exit(1);
  }

  console.log('release-preflight: package metadata looks ready for release.');
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main();
}
