/**
 * Runtime validation for generated reports.
 *
 * Zod is used as an internal invariant check plus a public contract for
 * consumers of the JSON report.
 */
import { z } from 'zod';
import {
  CONFIDENCE_LEVELS,
  FINDING_CATEGORIES,
  HANDLER_STATUSES,
  type ScanReport,
} from './types.js';

const confidenceSchema = z.enum(
  CONFIDENCE_LEVELS as unknown as [string, ...string[]],
);
const categorySchema = z.enum(
  FINDING_CATEGORIES as unknown as [string, ...string[]],
);
const handlerStatusSchema = z.enum(
  HANDLER_STATUSES as unknown as [string, ...string[]],
);

export const FindingSchema = z.object({
  id: z.string().regex(/^PHANTOM-[0-9a-f]{12}$/),
  category: categorySchema,
  title: z.string().min(1),
  file: z.string().min(1),
  line: z.number().int().positive(),
  evidence: z.string(),
  explanation: z.string().min(1),
  confidence: confidenceSchema,
  limitations: z.array(z.string()),
});

const httpEffectSchema = z.object({
  kind: z.literal('http'),
  file: z.string().min(1),
  line: z.number().int().positive(),
  source: z.enum(['fetch', 'axios']),
  method: z.string().min(1),
  url: z.string().min(1),
  callText: z.string(),
  matchedRoute: z.string().optional(),
});

const stateEffectSchema = z.object({
  kind: z.literal('state-update'),
  file: z.string().min(1),
  line: z.number().int().positive(),
  setter: z.string().min(1),
  callText: z.string(),
});

const navigationEffectSchema = z.object({
  kind: z.literal('navigation'),
  file: z.string().min(1),
  line: z.number().int().positive(),
  target: z.string().min(1),
  callText: z.string(),
});

const uiEffectSchema = z.object({
  kind: z.literal('ui'),
  file: z.string().min(1),
  line: z.number().int().positive(),
  description: z.string().min(1),
  callText: z.string(),
});

const handlerSchema = z.object({
  file: z.string().min(1),
  line: z.number().int().positive(),
  column: z.number().int().nonnegative(),
  element: z.string().min(1),
  event: z.string().min(1),
  expression: z.string(),
  elementText: z.string(),
  status: handlerStatusSchema,
  chain: z.array(z.string()),
  effects: z.array(
    z.discriminatedUnion('kind', [
      httpEffectSchema,
      stateEffectSchema,
      navigationEffectSchema,
      uiEffectSchema,
    ]),
  ),
  unresolvedCalls: z.array(z.string()),
  limitations: z.array(z.string()),
});

export const ScanReportSchema = z.object({
  schemaVersion: z.literal(1),
  tool: z.object({
    name: z.literal('phantom'),
    version: z.string().min(1),
  }),
  projectRoot: z.string().min(1),
  generatedAt: z.string().min(1),
  summary: z.object({
    filesDiscovered: z.number().int().nonnegative(),
    filesParsed: z.number().int().nonnegative(),
    filesWithSyntaxErrors: z.number().int().nonnegative(),
    findingCount: z.number().int().nonnegative(),
    findingsByCategory: z.record(z.string(), z.number().int().nonnegative()),
    findingsByConfidence: z.object({
      high: z.number().int().nonnegative(),
      medium: z.number().int().nonnegative(),
      low: z.number().int().nonnegative(),
    }),
    handlersByStatus: z.object({
      connected: z.number().int().nonnegative(),
      empty: z.number().int().nonnegative(),
      'no-observable-effect': z.number().int().nonnegative(),
      unresolved: z.number().int().nonnegative(),
    }),
    routeCount: z.number().int().nonnegative(),
  }),
  files: z.array(
    z.object({
      path: z.string().min(1),
      parsed: z.boolean(),
      syntaxErrorCount: z.number().int().nonnegative(),
    }),
  ),
  routes: z.array(
    z.object({
      file: z.string().min(1),
      kind: z.enum(['app-api', 'app-page', 'pages-api', 'pages-page']),
      route: z.string(),
      methods: z.array(z.string()),
    }),
  ),
  handlers: z.array(handlerSchema),
  findings: z.array(FindingSchema),
  parseErrors: z.array(
    z.object({
      file: z.string().min(1),
      line: z.number().int().positive(),
      column: z.number().int().nonnegative(),
      message: z.string().min(1),
    }),
  ),
  limitations: z.array(z.string()),
});

/** Validates a report, throwing a readable error when the shape drifts. */
export function validateReport(report: ScanReport): ScanReport {
  const result = ScanReportSchema.safeParse(report);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Internal report validation failed: ${detail}`);
  }
  return result.data as ScanReport;
}
