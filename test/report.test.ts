import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createFinding,
  dedupeFindings,
  type FindingDraft,
} from '../src/core/findings.js';
import { renderTextReport } from '../src/core/report.js';
import { ScanReportSchema, validateReport } from '../src/core/report-schema.js';
import { PhantomError, scanProject } from '../src/core/scan.js';
import { FIXED_CLOCK, fixturePath, scanFixture } from './helpers.js';

describe('report contract', () => {
  it('produces a Zod-valid report with all required finding fields', async () => {
    const report = await scanFixture('empty-handler');
    expect(() => validateReport(report)).not.toThrow();
    expect(ScanReportSchema.safeParse(report).success).toBe(true);

    for (const finding of report.findings) {
      expect(finding.id).toMatch(/^PHANTOM-[0-9a-f]{12}$/);
      expect(finding.category.length).toBeGreaterThan(0);
      expect(finding.file.length).toBeGreaterThan(0);
      expect(finding.line).toBeGreaterThan(0);
      expect(finding.evidence.length).toBeGreaterThan(0);
      expect(finding.explanation.length).toBeGreaterThan(0);
      expect(['high', 'medium', 'low']).toContain(finding.confidence);
      expect(Array.isArray(finding.limitations)).toBe(true);
    }
  });

  it('deduplicates by stable finding ID only', () => {
    const draft: FindingDraft = {
      category: 'event-handler-empty',
      title: 'Event handler is empty',
      file: 'src/App.tsx',
      line: 4,
      evidence: '<button>',
      explanation: 'No code runs.',
      confidence: 'high',
      limitations: [],
      key: 'button:onClick:one',
      column: 10,
    };
    const left = createFinding(draft);
    const right = createFinding({ ...draft, key: 'button:onClick:two', column: 40 });

    expect(dedupeFindings([left, left, right])).toEqual([left, right]);
    expect(left.id).not.toBe(right.id);
  });

  it('keeps finding IDs unique and JSON-serializable', async () => {
    const report = await scanFixture('unused-helper');
    const ids = report.findings.map((finding) => finding.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it('is deterministic for the same source and clock', async () => {
    const first = await scanFixture('connected-helper');
    const second = await scanFixture('connected-helper');
    expect(second).toEqual(first);
  });

  it('documents global limitations and read-only behavior', async () => {
    const report = await scanFixture('valid-buttons');
    const limitations = report.limitations.join(' ');
    expect(limitations).toContain('never executes');
    expect(limitations).toContain('never modified');
  });

  it('never modifies scanned source files', async () => {
    const sourcePath = path.join(
      fixturePath('connected-fetch'),
      'src',
      'FetchButton.tsx',
    );
    const before = fs.readFileSync(sourcePath, 'utf8');
    const modifiedBefore = fs.statSync(sourcePath).mtimeMs;

    await scanFixture('connected-fetch');

    expect(fs.readFileSync(sourcePath, 'utf8')).toBe(before);
    expect(fs.statSync(sourcePath).mtimeMs).toBe(modifiedBefore);
  });

  it('escapes terminal control characters in text output', async () => {
    const report = await scanFixture('empty-handler');
    const finding = report.findings[0];
    expect(finding).toBeDefined();
    if (!finding) return;

    const hostile = {
      ...report,
      findings: [
        { ...finding, evidence: 'x\u001b[31mowned\u0000y' },
        ...report.findings.slice(1),
      ],
      routes: [
        {
          file: 'app/\u001b[2J/page.tsx',
          kind: 'app-page' as const,
          route: '/\u001b[31m',
          methods: [],
        },
      ],
    };

    const text = renderTextReport(hostile);
    expect(text).not.toContain('\u001b');
    expect(text).not.toContain('\u0000');
    expect(text).toContain('\\x1b');
    expect(text).toContain('\\x00');
  });

  it('renders a readable terminal summary that never claims runtime proof', async () => {
    const report = await scanFixture('empty-handler');
    const text = renderTextReport(report);
    expect(text).toContain('PHANTOM');
    expect(text).toContain('Findings');
    expect(text).toContain('[HIGH]');
    expect(text).toContain('Static analysis only');
  });

  it('rejects a missing project directory with a clear error', async () => {
    await expect(
      scanProject({
        root: fixturePath('does-not-exist'),
        clock: FIXED_CLOCK,
      }),
    ).rejects.toThrow(PhantomError);
  });
});
