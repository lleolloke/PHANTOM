/**
 * Conservative secret redaction for report excerpts.
 *
 * Reports intentionally include short source excerpts so findings can be
 * understood without opening the file. Those excerpts may contain credentials
 * that happen to live in JSX attributes, fetch options, or helper bodies.
 * This module masks recognized secret *values* while keeping the surrounding
 * structural code intact.
 *
 * Redaction is applied to generated text and JSON reports. It never touches
 * scanned source files.
 */

import type {
  Finding,
  HandlerAnalysis,
  HandlerEffect,
  ScanReport,
} from './types.js';

export const REDACTED = '[REDACTED]';

const PRIVATE_KEY_REPLACEMENT = '[REDACTED PRIVATE KEY]';
const PRIVATE_KEY_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g;
const PRIVATE_KEY_END = /-----END [A-Z0-9 ]*PRIVATE KEY-----/g;

/**
 * Sensitive query parameters. The path and parameter name are preserved so the
 * request remains useful for navigation and route matching.
 */
const SENSITIVE_QUERY =
  /([?&](?:access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|api[_-]?key|apikey|password|passwd|pwd|secret|client[_-]?secret|signature|sig|token)=)([^&\s#'"`)]+)/gi;

/**
 * Authorization header values are replaced in full, including the scheme.
 * The value pattern accepts escaped characters so `"prefix\"secret"` cannot
 * terminate the match early and leak the remainder.
 */
const AUTHORIZATION_HEADER =
  /(["']?(?:proxy-)?authorization["']?\s*[:=]\s*)(["'`])((?:[^"'`\\\n]|\\.)*)\2/gi;

/**
 * Object/JSX fields whose names strongly imply a credential. The surrounding
 * field name and quotes are preserved. Cookie and token headers are included
 * because they commonly carry session material in fetch/request options.
 */
const SENSITIVE_FIELD =
  /(["']?(?:password|passwd|pwd|secret|client[_-]?secret|secret[_-]?key|token|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|api[_-]?key|apikey|private[_-]?key|session[_-]?id|signature|sig|x[_-]?api[_-]?key|api[_-]?token|cookie|set[_-]?cookie|x[_-]?auth[_-]?token)["']?\s*[:=]\s*)(["'`])((?:[^"'`\\\n]|\\.)*)\2/gi;

/** `Authorization: Bearer …` / `Basic …` values outside a recognizable field. */
const AUTH_SCHEME = /\b(Bearer|Basic)\s+([A-Za-z0-9._~+/=-]{8,})/gi;

/** URL-embedded credentials: `https://user:password@host`. */
const URL_CREDENTIALS =
  /\b([a-z][a-z0-9+.-]*:\/\/)([^\s/:@]+):([^\s/@]+)@/gi;

/**
 * Well-known credential formats. These are matched anywhere in an excerpt so a
 * token copied into a header, query string, or variable initializer is caught.
 */
const TOKEN_FORMATS: RegExp[] = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}(?![A-Za-z0-9])/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}(?![A-Za-z0-9])/g,
  /\bglpat-[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g,
  /\bAKIA[0-9A-Z]{16}(?![A-Z0-9])/g,
  /\bnpm_[A-Za-z0-9]{36}(?![A-Za-z0-9])/g,
  /\bwhsec_[A-Za-z0-9]{16,}(?![A-Za-z0-9])/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}(?![A-Za-z0-9])/g,
  /\bsk-[A-Za-z0-9_-]{16,}(?![A-Za-z0-9_-])/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}(?![A-Za-z0-9-])/g,
  /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g,
  /\bSG\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?![A-Za-z0-9_-])/g,
];

/**
 * Masks PEM private-key blocks. A complete block is replaced through its
 * matching `END` marker; an incomplete block is replaced through the end of the
 * excerpt so a copied fragment cannot leak key material.
 *
 * This is a linear scan: regex `lastIndex` values only move forward, and an
 * unmatched `BEGIN` consumes the remainder once instead of rescanning to EOF
 * from every marker.
 */
function redactPrivateKeyMaterial(value: string): string {
  let result = '';
  let cursor = 0;

  PRIVATE_KEY_BEGIN.lastIndex = 0;
  let begin: RegExpExecArray | null;
  while ((begin = PRIVATE_KEY_BEGIN.exec(value)) !== null) {
    result += value.slice(cursor, begin.index);

    const blockStart = begin.index + begin[0].length;
    PRIVATE_KEY_END.lastIndex = blockStart;
    const end = PRIVATE_KEY_END.exec(value);

    result += PRIVATE_KEY_REPLACEMENT;

    if (!end) {
      // No closing marker: drop everything to EOF rather than exposing the
      // partially copied key body.
      cursor = value.length;
      break;
    }

    cursor = end.index + end[0].length;
    PRIVATE_KEY_BEGIN.lastIndex = cursor;
  }

  result += value.slice(cursor);
  return result;
}

/**
 * Masks recognized secret values in an arbitrary excerpt. Idempotent: running
 * it twice produces the same string.
 */
export function redactSensitiveText(value: string): string {
  if (!value) return value;

  let result = redactPrivateKeyMaterial(value);

  result = result.replace(
    SENSITIVE_QUERY,
    (_match, prefix: string) => `${prefix}${REDACTED}`,
  );

  result = result.replace(
    AUTHORIZATION_HEADER,
    (_match, prefix: string, quote: string) =>
      `${prefix}${quote}${REDACTED}${quote}`,
  );

  result = result.replace(
    SENSITIVE_FIELD,
    (_match, prefix: string, quote: string) =>
      `${prefix}${quote}${REDACTED}${quote}`,
  );

  result = result.replace(
    AUTH_SCHEME,
    (_match, scheme: string) => `${scheme} ${REDACTED}`,
  );

  result = result.replace(
    URL_CREDENTIALS,
    (_match, scheme: string, user: string) =>
      `${scheme}${user}:${REDACTED}@`,
  );

  for (const pattern of TOKEN_FORMATS) {
    result = result.replace(pattern, REDACTED);
  }

  return result;
}

function redactEffect(effect: HandlerEffect): HandlerEffect {
  switch (effect.kind) {
    case 'http':
      return {
        ...effect,
        url: redactSensitiveText(effect.url),
        callText: redactSensitiveText(effect.callText),
      };
    case 'state-update':
      return { ...effect, callText: redactSensitiveText(effect.callText) };
    case 'navigation':
      return {
        ...effect,
        target: redactSensitiveText(effect.target),
        callText: redactSensitiveText(effect.callText),
      };
    case 'ui':
      return {
        ...effect,
        description: redactSensitiveText(effect.description),
        callText: redactSensitiveText(effect.callText),
      };
  }
}

function redactHandler(handler: HandlerAnalysis): HandlerAnalysis {
  return {
    ...handler,
    expression: redactSensitiveText(handler.expression),
    elementText: redactSensitiveText(handler.elementText),
    effects: handler.effects.map(redactEffect),
    unresolvedCalls: handler.unresolvedCalls.map(redactSensitiveText),
  };
}

function redactFinding(finding: Finding): Finding {
  return {
    ...finding,
    evidence: redactSensitiveText(finding.evidence),
    explanation: redactSensitiveText(finding.explanation),
  };
}

/**
 * Returns a copy of the report with secret values masked in every free-form
 * excerpt. Files, line numbers, symbols, and control flow are preserved.
 */
export function redactReport(report: ScanReport): ScanReport {
  return {
    ...report,
    handlers: report.handlers.map(redactHandler),
    findings: report.findings.map(redactFinding),
    parseErrors: report.parseErrors.map((parseError) => ({
      ...parseError,
      message: redactSensitiveText(parseError.message),
    })),
  };
}
