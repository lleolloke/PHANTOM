import type {
  HandlerAnalysis,
  HandlerEffect,
  ScanReport,
} from './types.js';

const MAX_LIST_ITEMS = 25;
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/g;

/**
 * Escapes C0/C1 control characters so scanned source cannot inject ANSI
 * sequences, carriage returns, or NUL bytes into a terminal or CI log.
 */
function escapeControlCharacters(value: string): string {
  return value.replace(CONTROL_CHARACTERS, (character) => {
    if (character === '\n') return '\\n';
    if (character === '\r') return '\\r';
    if (character === '\t') return '\\t';
    return `\\x${character.charCodeAt(0).toString(16).padStart(2, '0')}`;
  });
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value.padEnd(width, ' ');
}

function describeEffect(effect: HandlerEffect): string {
  switch (effect.kind) {
    case 'http':
      return `${effect.source} ${effect.method} ${effect.url}${
        effect.matchedRoute ? ` → ${effect.matchedRoute}` : ''
      }`;
    case 'state-update':
      return `state update ${effect.setter}()`;
    case 'navigation':
      return `navigation ${effect.target}`;
    case 'ui':
      return effect.description;
  }
}

function summarizeHandler(handler: HandlerAnalysis): string {
  if (handler.status === 'connected') {
    const effects = handler.effects.map(describeEffect).join(', ');
    const chain = handler.chain.length > 0 ? ` via ${handler.chain.join(' → ')}` : '';
    return `connected: ${effects}${chain}`;
  }
  return handler.status;
}

function renderRoutes(report: ScanReport): string[] {
  if (report.routes.length === 0) return ['  (no Next.js routes detected)'];

  const lines = report.routes.slice(0, MAX_LIST_ITEMS).map((route) => {
    const methods = route.methods.length > 0 ? ` [${route.methods.join(', ')}]` : '';
    return `  ${pad(route.route, 34)} ${pad(route.kind, 10)} ${route.file}${methods}`;
  });
  if (report.routes.length > MAX_LIST_ITEMS) {
    lines.push(`  … ${report.routes.length - MAX_LIST_ITEMS} more route files`);
  }
  return lines;
}

function renderHandlers(report: ScanReport): string[] {
  if (report.handlers.length === 0) return ['  (no onClick/onSubmit handlers found)'];

  const lines = report.handlers.slice(0, MAX_LIST_ITEMS).map((handler) => {
    const location = `${handler.file}:${handler.line}`;
    const control = `<${handler.element}> ${handler.event}`;
    return `  ${pad(location, 34)} ${pad(control, 22)} ${summarizeHandler(handler)}`;
  });
  if (report.handlers.length > MAX_LIST_ITEMS) {
    lines.push(`  … ${report.handlers.length - MAX_LIST_ITEMS} more handlers`);
  }
  return lines;
}

/**
 * Human-readable terminal summary. JSON remains the canonical output; this is
 * a convenience view and deliberately omits the full limitations text.
 */
export function renderTextReport(report: ScanReport): string {
  const lines: string[] = [];
  const { summary } = report;

  lines.push(`PHANTOM ${report.tool.version} · static UI/API connectivity scan`);
  lines.push('');
  lines.push(`Project   ${report.projectRoot}`);
  lines.push(`Generated ${report.generatedAt}`);
  lines.push(
    `Files     ${summary.filesDiscovered} discovered · ${summary.filesParsed} parsed · ` +
      `${summary.filesWithSyntaxErrors} with syntax errors`,
  );
  lines.push(`Routes    ${summary.routeCount}`);
  lines.push(
    `Handlers  ${report.handlers.length} analyzed · ${summary.handlersByStatus.connected} connected · ` +
      `${summary.handlersByStatus.empty} empty · ${summary.handlersByStatus['no-observable-effect']} no effect · ` +
      `${summary.handlersByStatus.unresolved} unresolved`,
  );
  lines.push(
    `Findings  ${summary.findingCount} (${summary.findingsByConfidence.high} high · ` +
      `${summary.findingsByConfidence.medium} medium · ${summary.findingsByConfidence.low} low)`,
  );

  lines.push('');
  lines.push('Routes');
  lines.push(...renderRoutes(report));

  lines.push('');
  lines.push('Handlers');
  lines.push(...renderHandlers(report));

  lines.push('');
  lines.push('Findings');
  if (report.findings.length === 0) {
    lines.push('  No findings.');
    lines.push(
      '  This does not prove the project is fully connected; it means no rule matched.',
    );
  } else {
    report.findings.forEach((finding, index) => {
      lines.push('');
      lines.push(
        `  ${index + 1}. [${finding.confidence.toUpperCase()}] ${finding.title}  (${finding.category})`,
      );
      lines.push(`     ${finding.file}:${finding.line}`);
      if (finding.evidence) {
        lines.push(`     Evidence: ${finding.evidence}`);
      }
      lines.push(`     ${finding.explanation}`);
      if (finding.limitations.length > 0) {
        lines.push('     Limitations:');
        for (const limitation of finding.limitations) {
          lines.push(`       - ${limitation}`);
        }
      }
    });
  }

  if (report.parseErrors.length > 0) {
    lines.push('');
    lines.push('Syntax errors');
    for (const parseError of report.parseErrors.slice(0, MAX_LIST_ITEMS)) {
      lines.push(
        `  ${parseError.file}:${parseError.line}:${parseError.column}  ${parseError.message}`,
      );
    }
    if (report.parseErrors.length > MAX_LIST_ITEMS) {
      lines.push(`  … ${report.parseErrors.length - MAX_LIST_ITEMS} more`);
    }
  }

  lines.push('');
  lines.push(
    'Static analysis only. PHANTOM never executes the project and does not prove runtime behavior.',
  );

  return `${lines.map(escapeControlCharacters).join('\n')}\n`;
}
