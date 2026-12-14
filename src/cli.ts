#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { Command, CommanderError } from 'commander';
import { z } from 'zod';
import { renderTextReport } from './core/report.js';
import { PhantomError, scanProject } from './core/scan.js';
import type { Confidence, ScanReport } from './core/types.js';
import { VERSION } from './version.js';

const FormatSchema = z.enum(['text', 'json']);
const FailOnSchema = z.enum(['none', 'low', 'medium', 'high']);

type FailOn = z.infer<typeof FailOnSchema>;
type OutputFormat = z.infer<typeof FormatSchema>;

interface ScanCommandOptions {
  json?: string | boolean;
  format: string;
  failOn: string;
  include: string[];
  exclude: string[];
  debug?: boolean;
}

const CONFIDENCE_RANK: Record<Confidence, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

const FAIL_ON_RANK: Record<FailOn, number> = {
  none: Number.POSITIVE_INFINITY,
  low: 0,
  medium: 1,
  high: 2,
};

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/**
 * Closing a pipe early (`phantom scan … | head`) is a normal shell operation.
 * Treat EPIPE as a clean termination instead of an unhandled exception, while
 * leaving other stream errors fatal.
 */
function handleBrokenPipe(stream: NodeJS.WriteStream): void {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') {
      process.exit(process.exitCode ?? 0);
    }
    throw error;
  });
}

function parseChoice<T extends string>(
  schema: z.ZodType<T>,
  value: string,
  label: string,
  allowed: readonly string[],
): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new PhantomError(
      `Invalid ${label} "${value}". Expected one of: ${allowed.join(', ')}.`,
    );
  }
  return result.data;
}

/** Returns the process exit code (0 = below threshold, 1 = findings). */
function exitCodeFor(report: ScanReport, failOn: FailOn): number {
  const threshold = FAIL_ON_RANK[failOn];
  if (threshold === Number.POSITIVE_INFINITY) return 0;
  const failing = report.findings.some(
    (finding) => CONFIDENCE_RANK[finding.confidence] >= threshold,
  );
  return failing ? 1 : 0;
}

async function writeJsonReport(target: string, json: string): Promise<string> {
  const absolute = path.resolve(target);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, json, 'utf8');
  return absolute;
}

async function runScan(target: string, options: ScanCommandOptions): Promise<void> {
  const format: OutputFormat = parseChoice(
    FormatSchema,
    options.format,
    'format',
    ['text', 'json'],
  );
  const failOn: FailOn = parseChoice(
    FailOnSchema,
    options.failOn,
    'fail-on level',
    ['none', 'low', 'medium', 'high'],
  );

  const report = await scanProject({
    root: target,
    include: options.include,
    exclude: options.exclude,
  });

  const json = `${JSON.stringify(report, null, 2)}\n`;

  if (format === 'json') {
    process.stdout.write(json);
  } else {
    process.stdout.write(renderTextReport(report));
  }

  if (options.json !== undefined) {
    const destination =
      typeof options.json === 'string' ? options.json : 'phantom-report.json';
    const written = await writeJsonReport(destination, json);
    if (format !== 'json') {
      process.stdout.write(`\nJSON report written to ${written}\n`);
    }
  }

  process.exitCode = exitCodeFor(report, failOn);
  if (process.exitCode !== 0) {
    process.stderr.write(
      `\nphantom: failing because findings at or above "${failOn}" confidence were found (use --fail-on to change).\n`,
    );
  }
}

function buildProgram(): Command {
  const program = new Command();

  // Throw instead of exiting so main() can map Commander usage errors to the
  // documented exit code 2. Subcommands inherit this callback when created.
  program.exitOverride();

  program
    .name('phantom')
    .description(
      'Static analysis for React/TypeScript projects: trace event handlers to HTTP calls and surface potentially disconnected UI.',
    )
    .version(VERSION, '-v, --version', 'print the PHANTOM version')
    .showHelpAfterError();

  program
    .command('scan')
    .description('scan a project directory (read-only)')
    .argument('<path>', 'project directory to scan')
    .option(
      '--json [path]',
      'write the JSON report to a file (default: phantom-report.json)',
    )
    .option('--format <format>', 'stdout format: text or json', 'text')
    .option(
      '--fail-on <level>',
      'exit 1 when findings at or above this confidence exist: none, low, medium, high',
      'high',
    )
    .option('--include <glob>', 'additional include glob (repeatable)', collect, [])
    .option('--exclude <glob>', 'additional exclude glob (repeatable)', collect, [])
    .option('--debug', 'print stack traces on unexpected errors')
    .action(async (target: string, options: ScanCommandOptions) => {
      try {
        await runScan(target, options);
      } catch (error) {
        if (error instanceof PhantomError) {
          process.stderr.write(`phantom: ${error.message}\n`);
          process.exitCode = 2;
          return;
        }
        process.stderr.write(
          `phantom: unexpected error: ${
            error instanceof Error ? error.message : String(error)
          }\n`,
        );
        if (options.debug && error instanceof Error && error.stack) {
          process.stderr.write(`${error.stack}\n`);
        }
        process.exitCode = 2;
      }
    });

  program.addHelpText(
    'after',
    [
      '',
      'Examples:',
      '  $ phantom scan ./project',
      '  $ phantom scan ./project --json report.json',
      '  $ phantom scan ./project --format json --fail-on none',
      '',
      'PHANTOM is read-only and never modifies scanned source files.',
    ].join('\n'),
  );

  return program;
}

handleBrokenPipe(process.stdout);
handleBrokenPipe(process.stderr);

async function main(): Promise<void> {
  const program = buildProgram();
  try {
    await program.parseAsync(process.argv);
  } catch (error) {
    if (error instanceof CommanderError) {
      // Commander uses 0 for --help/--version and 1 for usage errors. PHANTOM
      // reserves 1 for findings, so usage errors become 2.
      process.exitCode = error.exitCode === 0 ? 0 : 2;
      return;
    }
    throw error;
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `phantom: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 2;
});
