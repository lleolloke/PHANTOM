/**
 * Shared report and analysis types.
 *
 * PHANTOM never claims runtime certainty. Every finding carries a confidence
 * level and an explicit list of limitations.
 */

export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

export const FINDING_CATEGORIES = [
  'syntax-error',
  'event-handler-empty',
  'event-handler-no-observable-effect',
  'event-handler-effect-unresolved',
  'api-helper-potentially-unused',
] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export const HANDLER_STATUSES = [
  'connected',
  'empty',
  'no-observable-effect',
  'unresolved',
] as const;
export type HandlerStatus = (typeof HANDLER_STATUSES)[number];

export type EffectKind = 'http' | 'state-update' | 'navigation' | 'ui';

export interface HttpEffect {
  kind: 'http';
  file: string;
  line: number;
  source: 'fetch' | 'axios';
  method: string;
  url: string;
  callText: string;
  matchedRoute?: string;
}

export interface StateEffect {
  kind: 'state-update';
  file: string;
  line: number;
  setter: string;
  callText: string;
}

export interface NavigationEffect {
  kind: 'navigation';
  file: string;
  line: number;
  target: string;
  callText: string;
}

export interface UiEffect {
  kind: 'ui';
  file: string;
  line: number;
  description: string;
  callText: string;
}

export type HandlerEffect = HttpEffect | StateEffect | NavigationEffect | UiEffect;

export interface Finding {
  id: string;
  category: FindingCategory;
  title: string;
  file: string;
  line: number;
  evidence: string;
  explanation: string;
  confidence: Confidence;
  limitations: string[];
}

export interface ParseError {
  file: string;
  line: number;
  column: number;
  message: string;
}

export interface ScannedFile {
  path: string;
  parsed: boolean;
  syntaxErrorCount: number;
}

export type RouteKind = 'app-api' | 'app-page' | 'pages-api' | 'pages-page';

export interface RouteInfo {
  file: string;
  kind: RouteKind;
  route: string;
  methods: string[];
}

export interface HandlerAnalysis {
  file: string;
  line: number;
  column: number;
  element: string;
  event: string;
  expression: string;
  elementText: string;
  status: HandlerStatus;
  chain: string[];
  effects: HandlerEffect[];
  unresolvedCalls: string[];
  limitations: string[];
}

export interface ScanSummary {
  filesDiscovered: number;
  filesParsed: number;
  filesWithSyntaxErrors: number;
  findingCount: number;
  findingsByCategory: Record<string, number>;
  findingsByConfidence: Record<Confidence, number>;
  handlersByStatus: Record<HandlerStatus, number>;
  routeCount: number;
}

export interface ScanReport {
  schemaVersion: 1;
  tool: {
    name: 'phantom';
    version: string;
  };
  projectRoot: string;
  generatedAt: string;
  summary: ScanSummary;
  files: ScannedFile[];
  routes: RouteInfo[];
  handlers: HandlerAnalysis[];
  findings: Finding[];
  parseErrors: ParseError[];
  limitations: string[];
}
