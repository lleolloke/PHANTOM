import { createHash } from 'node:crypto';
import type {
  Confidence,
  Finding,
  FindingCategory,
} from './types.js';

export interface FindingDraft {
  category: FindingCategory;
  title: string;
  file: string;
  line: number;
  evidence: string;
  explanation: string;
  confidence: Confidence;
  limitations: string[];
  /** Extra discriminator for the stable ID (e.g. element + event). */
  key?: string;
  /**
   * 1-based column. Included in the stable ID so two identical findings on the
   * same line remain distinct.
   */
  column?: number;
}

/**
 * Builds a deterministic finding ID so repeated scans of the same code produce
 * the same IDs. IDs are stable across machines because only source-relative
 * data is hashed.
 */
export function createFinding(draft: FindingDraft): Finding {
  const hash = createHash('sha256')
    .update(
      [
        draft.category,
        draft.file,
        String(draft.line),
        draft.title,
        draft.key ?? '',
        String(draft.column ?? ''),
      ].join('|'),
    )
    .digest('hex')
    .slice(0, 12);

  return {
    id: `PHANTOM-${hash}`,
    category: draft.category,
    title: draft.title,
    file: draft.file,
    line: draft.line,
    evidence: draft.evidence,
    explanation: draft.explanation,
    confidence: draft.confidence,
    limitations: [...new Set(draft.limitations)],
  };
}

/**
 * Removes duplicate findings produced by overlapping rules. The stable finding
 * ID is the only key, so distinct findings that share a file and line are kept.
 */
export function dedupeFindings(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const result: Finding[] = [];

  for (const finding of findings) {
    if (seen.has(finding.id)) continue;
    seen.add(finding.id);
    result.push(finding);
  }

  return result;
}

const CONFIDENCE_RANK: Record<Confidence, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

/** Stable ordering: confidence first, then file, then line. */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const confidence = CONFIDENCE_RANK[a.confidence] - CONFIDENCE_RANK[b.confidence];
    if (confidence !== 0) return confidence;
    const file = a.file.localeCompare(b.file);
    if (file !== 0) return file;
    return a.line - b.line;
  });
}
