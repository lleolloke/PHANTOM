import fs from 'node:fs/promises';
import path from 'node:path';
import { SyntaxKind, type Identifier, type SourceFile } from 'ts-morph';
import { discoverSourceFiles } from './discovery.js';
import { PhantomError } from './errors.js';
import { findEventBindings, truncate } from './events.js';
import {
  createFinding,
  dedupeFindings,
  sortFindings,
  type FindingDraft,
} from './findings.js';
import {
  collectHttpContext,
  type HttpContext,
} from './http.js';
import { loadProject } from './project.js';
import { redactReport } from './redact.js';
import { validateReport } from './report-schema.js';
import { detectRoute } from './routes.js';
import {
  analyzeEventBinding,
  collectStateSetters,
  type StateSetterIndex,
} from './trace.js';
import { detectPotentiallyUnusedApiHelpers } from './unused.js';
import {
  CONFIDENCE_LEVELS,
  FINDING_CATEGORIES,
  HANDLER_STATUSES,
  type Confidence,
  type Finding,
  type HandlerAnalysis,
  type HandlerStatus,
  type ScanReport,
  type ScannedFile,
} from './types.js';
import { VERSION } from '../version.js';

export interface ScanOptions {
  /** Project directory to scan. */
  root: string;
  /** Extra include globs, appended to the defaults. */
  include?: string[];
  /** Extra exclude globs, appended to the defaults. */
  exclude?: string[];
  /** Injectable clock for deterministic tests. */
  clock?: () => Date;
}

export { PhantomError } from './errors.js';

type StateSettersByFile = Map<SourceFile, StateSetterIndex>;

const GLOBAL_LIMITATIONS = [
  'Static analysis only: PHANTOM reasons about source code and never executes it. Findings are signals, not proof of runtime behavior.',
  'Supported JSX event attributes are onClick, onSubmit, onChange, onInput, onKeyDown, onKeyUp, onBlur, onFocus, onMouseEnter, onMouseLeave, onPointerDown, and onPointerUp. Other event props, render props, and imperative listeners are not analyzed.',
  'HTTP detection covers global fetch and axios default/namespace/named-method imports. Custom API clients, wrappers, and generated SDKs are not recognized.',
  'Next.js routes are detected from app/ and pages/ path conventions, not by reading next.config.',
  'Dynamic imports, indirect callbacks, higher-order functions, dependency injection, and external packages can hide real connections.',
  'Potentially unused helpers are detected by name-based reference counting inside the scanned files.',
  'Scanned source files are never modified, deleted, or rewritten.',
  'Import resolution may read dependency metadata and type declarations from node_modules, but dependency source code is never analyzed.',
  'Symbolic links are not followed; symlinked source files are skipped.',
  'Reports include short source excerpts. Recognized credentials are redacted automatically, but review reports before sharing them.',
];

function posix(value: string): string {
  return value.replaceAll('\\', '/');
}

function buildIdentifierIndex(sourceFiles: SourceFile[]): Map<string, Identifier[]> {
  const index = new Map<string, Identifier[]>();

  for (const sourceFile of sourceFiles) {
    for (const identifier of sourceFile.getDescendantsOfKind(SyntaxKind.Identifier)) {
      const name = identifier.getText();
      const existing = index.get(name);
      if (existing) existing.push(identifier);
      else index.set(name, [identifier]);
    }
  }

  return index;
}

function lineText(
  sourceFile: SourceFile | undefined,
  line: number,
  cache: Map<SourceFile, string[]>,
): string {
  if (!sourceFile) return '';
  let lines = cache.get(sourceFile);
  if (!lines) {
    lines = sourceFile.getFullText().split(/\r?\n/);
    cache.set(sourceFile, lines);
  }
  return lines[line - 1]?.trim() ?? '';
}

function syntaxErrorFindings(
  parseErrors: ScanReport['parseErrors'],
  sourceFilesByPath: Map<string, SourceFile>,
): FindingDraft[] {
  const lineCache = new Map<SourceFile, string[]>();

  return parseErrors.map((parseError) => ({
    category: 'syntax-error',
    title: 'Syntax error prevents reliable analysis',
    file: parseError.file,
    line: parseError.line,
    column: parseError.column,
    evidence: truncate(
      lineText(
        sourceFilesByPath.get(parseError.file),
        parseError.line,
        lineCache,
      ) || '(source line unavailable)',
    ),
    explanation:
      `${parseError.message.replace(/\.$/, '')}. PHANTOM records this as a confirmed syntax problem and continues scanning other files on a best-effort basis. ` +
      'Findings in this file may be incomplete or inaccurate.',
    confidence: 'high',
    limitations: [
      'Syntax errors are definite, but their downstream effect on other findings is not.',
      'PHANTOM does not attempt to repair or rewrite source files.',
    ],
    key: parseError.message,
  }));
}

function handlerFinding(analysis: HandlerAnalysis): FindingDraft | undefined {
  const base = {
    file: analysis.file,
    line: analysis.line,
    column: analysis.column,
    evidence: analysis.elementText,
    limitations: analysis.limitations,
    key: `${analysis.element}:${analysis.event}:${analysis.expression}`,
  };

  if (analysis.status === 'empty') {
    return {
      ...base,
      category: 'event-handler-empty',
      title: 'Event handler is empty',
      explanation:
        `The ${analysis.event} handler on <${analysis.element}> has an empty body. No code runs when the control is activated, so the UI affordance appears disconnected from any behavior. ` +
        'This is a static observation, not proof of a runtime defect.',
      confidence: 'high',
    };
  }

  if (analysis.status === 'no-observable-effect') {
    return {
      ...base,
      category: 'event-handler-no-observable-effect',
      title: 'Event handler has no statically observable effect',
      explanation:
        `The ${analysis.event} handler on <${analysis.element}> contains no recognized HTTP request, state update, navigation, or dialog. ` +
        'It may be a placeholder, or it may use effects PHANTOM does not recognize. Treat it as potentially disconnected, not confirmed broken.',
      confidence: 'medium',
    };
  }

  if (analysis.status === 'unresolved') {
    const unresolved = analysis.unresolvedCalls.slice(0, 3).join(', ');
    return {
      ...base,
      category: 'event-handler-effect-unresolved',
      title: 'Event handler effect could not be resolved',
      explanation:
        `The ${analysis.event} handler on <${analysis.element}> calls code PHANTOM could not statically resolve` +
        `${unresolved ? `: ${unresolved}` : ''}. The handler may be connected at runtime through an external library, a callback, or dynamic dispatch. ` +
        'This low-confidence finding is not evidence that the button is broken.',
      confidence: 'low',
    };
  }

  return undefined;
}

function countBy<T extends string>(
  values: T[],
  all: readonly T[],
): Record<T, number> {
  const counts = Object.fromEntries(all.map((value) => [value, 0])) as Record<T, number>;
  for (const value of values) counts[value] += 1;
  return counts;
}

function buildSummary(
  files: ScannedFile[],
  handlers: HandlerAnalysis[],
  findings: Finding[],
  routes: ScanReport['routes'],
): ScanReport['summary'] {
  return {
    filesDiscovered: files.length,
    filesParsed: files.filter((file) => file.parsed).length,
    filesWithSyntaxErrors: files.filter((file) => file.syntaxErrorCount > 0).length,
    findingCount: findings.length,
    findingsByCategory: countBy(
      findings.map((finding) => finding.category),
      FINDING_CATEGORIES,
    ),
    findingsByConfidence: Object.fromEntries(
      CONFIDENCE_LEVELS.map((level) => [
        level,
        findings.filter((finding) => finding.confidence === level).length,
      ]),
    ) as Record<Confidence, number>,
    handlersByStatus: countBy(
      handlers.map((handler) => handler.status),
      HANDLER_STATUSES,
    ) as Record<HandlerStatus, number>,
    routeCount: routes.length,
  };
}

/**
 * Scans one project directory and returns a validated, serializable report.
 * Read-only: no scanned file is ever written.
 */
export async function scanProject(options: ScanOptions): Promise<ScanReport> {
  const root = path.resolve(options.root);
  let directory: Awaited<ReturnType<typeof fs.stat>>;
  try {
    directory = await fs.stat(root);
  } catch {
    throw new PhantomError(`Project directory not found: ${root}`);
  }
  if (!directory.isDirectory()) {
    throw new PhantomError(`Not a directory: ${root}`);
  }

  const relativeFilePaths = await discoverSourceFiles(root, {
    ...(options.include ? { include: options.include } : {}),
    ...(options.exclude ? { exclude: options.exclude } : {}),
  });
  if (relativeFilePaths.length === 0) {
    throw new PhantomError(
      `No source files found under ${root}. Check the path, --include patterns, and ignored directories.`,
    );
  }
  const loaded = loadProject(root, relativeFilePaths);

  const sourceFilesByPath = new Map<string, SourceFile>();
  for (const [sourceFile, relativePath] of loaded.relativePaths) {
    sourceFilesByPath.set(relativePath, sourceFile);
  }

  const routes: ScanReport['routes'] = [];
  for (const file of loaded.files) {
    const route = detectRoute(file.path, sourceFilesByPath.get(file.path));
    if (route) routes.push(route);
  }
  routes.sort((a, b) => a.file.localeCompare(b.file));

  const apiRouteFiles = new Set(
    routes
      .filter((route) => route.kind === 'app-api' || route.kind === 'pages-api')
      .map((route) => route.file),
  );

  const httpContexts = new Map<SourceFile, HttpContext>();
  const stateSettersByFile: StateSettersByFile = new Map();
  for (const sourceFile of loaded.sourceFiles) {
    httpContexts.set(sourceFile, collectHttpContext(sourceFile));
    stateSettersByFile.set(sourceFile, collectStateSetters(sourceFile));
  }

  const traceOptions = {
    relativePaths: loaded.relativePaths,
    routes,
    stateSettersByFile,
    httpContexts,
  };

  const handlers: HandlerAnalysis[] = [];
  const findingDrafts: FindingDraft[] = [];

  for (const sourceFile of loaded.sourceFiles) {
    for (const binding of findEventBindings(sourceFile)) {
      const analysis = analyzeEventBinding(binding, traceOptions);
      handlers.push(analysis);
      const finding = handlerFinding(analysis);
      if (finding) findingDrafts.push(finding);
    }
  }
  handlers.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

  const identifierIndex = buildIdentifierIndex(loaded.sourceFiles);
  findingDrafts.push(
    ...detectPotentiallyUnusedApiHelpers({
      sourceFiles: loaded.sourceFiles,
      relativePaths: loaded.relativePaths,
      httpContexts,
      apiRouteFiles,
      identifierIndex,
    }),
  );

  findingDrafts.push(
    ...syntaxErrorFindings(loaded.parseErrors, sourceFilesByPath),
  );

  const findings = sortFindings(
    dedupeFindings(findingDrafts.map((draft) => createFinding(draft))),
  );

  const report: ScanReport = {
    schemaVersion: 1,
    tool: { name: 'phantom', version: VERSION },
    projectRoot: posix(root),
    generatedAt: (options.clock?.() ?? new Date()).toISOString(),
    summary: buildSummary(loaded.files, handlers, findings, routes),
    files: loaded.files,
    routes,
    handlers,
    findings,
    parseErrors: [...loaded.parseErrors].sort(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
    ),
    limitations: GLOBAL_LIMITATIONS,
  };

  return validateReport(redactReport(report));
}
