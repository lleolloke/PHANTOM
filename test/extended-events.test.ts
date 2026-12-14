import { beforeAll, describe, expect, it } from 'vitest';
import { scanProject } from '../src/core/scan.js';
import type { HandlerAnalysis, ScanReport } from '../src/core/types.js';
import {
  FIXED_CLOCK,
  makeTempProject,
  scanFixture,
} from './helpers.js';

const EXTENDED_EVENTS = [
  'onChange',
  'onInput',
  'onKeyDown',
  'onKeyUp',
  'onBlur',
  'onFocus',
  'onMouseEnter',
  'onMouseLeave',
  'onPointerDown',
  'onPointerUp',
] as const;

function handlerFor(
  report: ScanReport,
  event: (typeof EXTENDED_EVENTS)[number] | 'onSubmit',
): HandlerAnalysis | undefined {
  return report.handlers.find((handler) => handler.event === event);
}

describe('extended JSX event attributes', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('extended-events');
  });

  it('discovers every new supported event alongside onSubmit', () => {
    expect(report.handlers).toHaveLength(EXTENDED_EVENTS.length + 1);
    expect(new Set(report.handlers.map((handler) => handler.event))).toEqual(
      new Set([...EXTENDED_EVENTS, 'onSubmit']),
    );
  });

  it('classifies state, HTTP, and navigation effects through the existing pipeline', () => {
    expect(handlerFor(report, 'onChange')?.status).toBe('connected');
    expect(handlerFor(report, 'onChange')?.effects).toContainEqual(
      expect.objectContaining({ kind: 'state-update', setter: 'setValue' }),
    );

    expect(handlerFor(report, 'onInput')?.status).toBe('connected');
    expect(handlerFor(report, 'onInput')?.chain).toContain('handleInput');
    expect(handlerFor(report, 'onInput')?.effects).toContainEqual(
      expect.objectContaining({ kind: 'http', source: 'fetch', method: 'GET' }),
    );

    expect(handlerFor(report, 'onKeyDown')?.status).toBe('connected');
    expect(handlerFor(report, 'onKeyDown')?.effects).toContainEqual(
      expect.objectContaining({ kind: 'navigation' }),
    );

    expect(handlerFor(report, 'onPointerDown')?.status).toBe('connected');
    expect(handlerFor(report, 'onPointerDown')?.effects).toContainEqual(
      expect.objectContaining({ kind: 'state-update', setter: 'setValue' }),
    );
  });

  it('follows imported, aliased, and useCallback handlers', () => {
    expect(handlerFor(report, 'onBlur')?.status).toBe('connected');
    expect(handlerFor(report, 'onBlur')?.chain).toContain('saveDraft');
    expect(handlerFor(report, 'onBlur')?.effects).toContainEqual(
      expect.objectContaining({ kind: 'http', method: 'POST', url: '/api/drafts' }),
    );

    expect(handlerFor(report, 'onPointerUp')?.status).toBe('connected');
    expect(handlerFor(report, 'onPointerUp')?.chain).toContain('saveDraft');

    expect(handlerFor(report, 'onFocus')?.status).toBe('connected');
    expect(handlerFor(report, 'onFocus')?.chain).toContain('handleFocus');
    expect(handlerFor(report, 'onFocus')?.effects).toContainEqual(
      expect.objectContaining({ kind: 'http', source: 'fetch', method: 'GET' }),
    );
  });

  it('keeps empty, unresolved, and non-empty-but-unrecognized handlers distinct', () => {
    expect(handlerFor(report, 'onKeyUp')?.status).toBe('empty');
    expect(handlerFor(report, 'onMouseEnter')?.status).toBe('unresolved');
    expect(handlerFor(report, 'onMouseEnter')?.unresolvedCalls).toContain(
      'props.onEnter',
    );

    const noEffect = handlerFor(report, 'onMouseLeave');
    expect(noEffect?.status).toBe('no-observable-effect');
    expect(noEffect?.effects).toEqual([]);

    expect(
      report.findings.map((finding) => finding.category).sort(),
    ).toEqual([
      'event-handler-effect-unresolved',
      'event-handler-empty',
      'event-handler-no-observable-effect',
    ]);
    expect(
      report.findings.find((finding) => finding.line === handlerFor(report, 'onKeyUp')?.line)
        ?.confidence,
    ).toBe('high');
  });

  it('analyzes native elements and custom components with the same rules', () => {
    expect(handlerFor(report, 'onChange')?.element).toBe('input');
    expect(handlerFor(report, 'onMouseEnter')?.element).toBe('div');
    expect(handlerFor(report, 'onBlur')?.element).toBe('input');
    expect(handlerFor(report, 'onPointerDown')?.element).toBe('TextField');
    expect(handlerFor(report, 'onPointerUp')?.element).toBe('TextField');
  });
});

describe('duplicate extended-event handlers', () => {
  it('keeps identical empty handlers distinct and ignores unsupported events', async () => {
    const project = makeTempProject({
      'src/Duplicates.tsx': [
        'export function Duplicates() {',
        '  return <div><input onChange={() => {}} /><input onChange={() => {}} /><input onDoubleClick={() => {}} /></div>;',
        '}',
        '',
      ].join('\n'),
    });

    try {
      const report = await scanProject({ root: project.root, clock: FIXED_CLOCK });
      expect(report.handlers).toHaveLength(2);
      expect(report.handlers.every((handler) => handler.event === 'onChange')).toBe(
        true,
      );
      expect(report.handlers.every((handler) => handler.status === 'empty')).toBe(true);
      expect(report.handlers[0]?.line).toBe(report.handlers[1]?.line);
      expect(report.handlers[0]?.column).not.toBe(report.handlers[1]?.column);
      expect(report.findings).toHaveLength(2);
      expect(new Set(report.findings.map((finding) => finding.id)).size).toBe(2);
    } finally {
      project.cleanup();
    }
  });
});
