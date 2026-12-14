export { scanProject, PhantomError, type ScanOptions } from './core/scan.js';
export {
  createFinding,
  dedupeFindings,
  sortFindings,
  type FindingDraft,
} from './core/findings.js';
export { renderTextReport } from './core/report.js';
export {
  REDACTED,
  redactReport,
  redactSensitiveText,
} from './core/redact.js';
export { discoverSourceFiles, DEFAULT_EXCLUDE } from './core/discovery.js';
export {
  CONFIDENCE_LEVELS,
  FINDING_CATEGORIES,
  HANDLER_STATUSES,
} from './core/types.js';
export type {
  Confidence,
  Finding,
  FindingCategory,
  HandlerAnalysis,
  HandlerEffect,
  HandlerStatus,
  HttpEffect,
  NavigationEffect,
  ParseError,
  RouteInfo,
  ScanReport,
  StateEffect,
  UiEffect,
} from './core/types.js';
export { ScanReportSchema, validateReport } from './core/report-schema.js';
export { VERSION } from './version.js';
