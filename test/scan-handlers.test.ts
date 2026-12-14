import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { scanProject } from '../src/core/scan.js';
import type { HandlerEffect, ScanReport } from '../src/core/types.js';
import {
  FIXED_CLOCK,
  fixturePath,
  makeTempProject,
  scanFixture,
} from './helpers.js';

function httpEffects(report: ScanReport): HandlerEffect[] {
  return report.handlers
    .flatMap((handler) => handler.effects)
    .filter((effect) => effect.kind === 'http');
}

describe('connected fetch button', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('connected-fetch');
  });

  it('does not flag a handler that reaches a fetch call through a local function', () => {
    expect(report.findings).toEqual([]);
    expect(report.handlers).toHaveLength(1);
    expect(report.handlers[0]?.status).toBe('connected');
  });

  it('records the traced call chain and the HTTP effect', () => {
    const handler = report.handlers[0];
    expect(handler?.chain).toContain('loadTodos');
    expect(handler?.effects).toContainEqual(
      expect.objectContaining({
        kind: 'http',
        source: 'fetch',
        method: 'GET',
        url: '/api/todos',
      }),
    );
    expect(handler?.effects).toContainEqual(
      expect.objectContaining({ kind: 'state-update', setter: 'setTodos' }),
    );
  });
});

describe('button connected to a helper that calls an API', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('connected-helper');
  });

  it('follows an imported helper instead of requiring fetch in the handler body', () => {
    expect(report.findings).toEqual([]);
    expect(report.handlers[0]?.status).toBe('connected');
    expect(report.handlers[0]?.chain).toEqual(
      expect.arrayContaining(['handleRefresh', 'getProfile']),
    );
  });

  it('normalizes dynamic template segments for matching and display', () => {
    expect(httpEffects(report)).toContainEqual(
      expect.objectContaining({
        source: 'fetch',
        method: 'GET',
        url: '/api/users/*',
      }),
    );
  });
});

describe('empty handlers', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('empty-handler');
  });

  it('reports empty inline and useCallback handlers as high confidence findings', () => {
    expect(report.handlers.map((handler) => handler.status)).toEqual(['empty', 'empty']);
    expect(report.findings).toHaveLength(2);
    for (const finding of report.findings) {
      expect(finding.category).toBe('event-handler-empty');
      expect(finding.confidence).toBe('high');
      expect(finding.limitations.length).toBeGreaterThan(0);
    }
    expect(new Set(report.findings.map((finding) => finding.id)).size).toBe(2);
  });
});

describe('form submit handler', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('form-submit');
  });

  it('detects onSubmit and onChange and follows them to axios and state', () => {
    expect(report.findings).toEqual([]);
    expect(report.handlers).toHaveLength(2);
    const submit = report.handlers.find((handler) => handler.event === 'onSubmit');
    expect(submit).toMatchObject({
      element: 'form',
      event: 'onSubmit',
      status: 'connected',
    });
    expect(report.handlers.find((handler) => handler.event === 'onChange')?.status).toBe(
      'connected',
    );
    expect(httpEffects(report)).toContainEqual(
      expect.objectContaining({
        source: 'axios',
        method: 'POST',
        url: '/api/login',
      }),
    );
  });
});

describe('valid buttons (false-positive guards)', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('valid-buttons');
  });

  it('does not flag state updates, useCallback fetch calls, or unbound buttons', () => {
    expect(report.findings).toEqual([]);
    expect(report.handlers).toHaveLength(2);
  });

  it('recognizes a state setter as an observable effect', () => {
    const counter = report.handlers.find((handler) => handler.file === 'src/Counter.tsx');
    expect(counter?.status).toBe('connected');
    expect(counter?.effects).toContainEqual(
      expect.objectContaining({ kind: 'state-update', setter: 'setCount' }),
    );
  });

  it('resolves a useCallback handler to its function body', () => {
    const refresh = report.handlers.find(
      (handler) => handler.file === 'src/RefreshButton.tsx',
    );
    expect(refresh?.status).toBe('connected');
    expect(refresh?.effects).toContainEqual(
      expect.objectContaining({ kind: 'http', method: 'POST', url: '/api/refresh' }),
    );
  });
});

describe('unresolved handler', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('unresolved-handler');
  });

  it('uses low-confidence findings instead of claiming the button is broken', () => {
    expect(report.handlers).toHaveLength(2);
    expect(report.handlers.every((handler) => handler.status === 'unresolved')).toBe(
      true,
    );
    expect(report.findings).toHaveLength(2);
    for (const finding of report.findings) {
      expect(finding.category).toBe('event-handler-effect-unresolved');
      expect(finding.confidence).toBe('low');
    }
    expect(new Set(report.findings.map((finding) => finding.id)).size).toBe(2);
  });

  it('reports unresolved property handlers with their source expression', () => {
    const propsFinding = report.findings.find((finding) =>
      finding.explanation.includes('props.onSave'),
    );
    expect(propsFinding).toBeDefined();
    expect(report.handlers[0]?.unresolvedCalls).toContain('props.onSave');
  });

  it('treats dynamic imports as an explicit limitation', () => {
    const dynamicFinding = report.findings.find((finding) =>
      finding.explanation.includes('dynamic import()'),
    );
    expect(dynamicFinding).toBeDefined();
    expect(dynamicFinding?.confidence).toBe('low');
  });
});

describe('handlers with no observable effect', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('no-effect-handler');
  });

  it('reports logging-only and compute-only handlers at medium confidence', () => {
    expect(report.handlers).toHaveLength(2);
    expect(
      report.handlers.every((handler) => handler.status === 'no-observable-effect'),
    ).toBe(true);
    expect(report.findings).toHaveLength(2);
    for (const finding of report.findings) {
      expect(finding.category).toBe('event-handler-no-observable-effect');
      expect(finding.confidence).toBe('medium');
      expect(finding.limitations.join(' ')).toContain('Logging');
    }
  });
});

describe('axios and fetch variants', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('http-variants');
  });

  it('detects all handlers as connected without false findings', () => {
    expect(report.handlers).toHaveLength(9);
    expect(report.handlers.every((handler) => handler.status === 'connected')).toBe(true);
    expect(report.findings).toEqual([]);
  });

  it('recognizes axios aliases, named imports, request config, and fetch options', () => {
    const effects = httpEffects(report);
    expect(effects).toContainEqual(
      expect.objectContaining({ source: 'axios', method: 'GET', url: '/api/items' }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({ source: 'axios', method: 'POST', url: '/api/items' }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({ source: 'axios', method: 'DELETE', url: '/api/items/1' }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({ source: 'axios', method: 'PUT', url: '/api/items/1' }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({ source: 'fetch', method: 'POST', url: '/api/items' }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({ source: 'fetch', method: 'GET', url: '/api/constants' }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({ source: 'fetch', method: 'GET', url: '/api/todos' }),
    );
  });

  it('recognizes navigation and dialog effects', () => {
    const effects = report.handlers.flatMap((handler) => handler.effects);
    expect(effects).toContainEqual(
      expect.objectContaining({ kind: 'navigation', target: "'/dashboard'" }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({ kind: 'ui', description: 'alert dialog' }),
    );
  });
});

describe('same-line findings', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('same-line-handlers');
  });

  it('keeps distinct findings that share the same file and line', () => {
    expect(report.handlers).toHaveLength(2);
    expect(report.handlers[0]?.line).toBe(report.handlers[1]?.line);
    expect(report.handlers[0]?.column).not.toBe(report.handlers[1]?.column);
    expect(report.findings).toHaveLength(2);
    expect(new Set(report.findings.map((finding) => finding.id)).size).toBe(2);
  });
});

describe('shadowed built-ins and imports', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('shadowed-effects');
  });

  it('does not treat a shadowed fetch, alert, router, axios, or setter as a real effect', () => {
    expect(report.handlers).toHaveLength(6);
    expect(report.handlers.flatMap((handler) => handler.effects)).toEqual([]);
    expect(report.handlers.every((handler) => handler.status !== 'connected')).toBe(
      true,
    );
  });

  it('does not treat a parameter that shadows a state setter as a state update', async () => {
    const project = makeTempProject({
      'src/Counter.tsx': [
        "import { useState } from 'react';",
        '',
        'function Inner({ setCount }: { setCount: (value: number) => void }) {',
        "  return <button onClick={() => setCount(1)}>Inner</button>;",
        '}',
        '',
        'export function Counter() {',
        '  const [count, setCount] = useState(0);',
        '  return (',
        '    <div>',
        '      <button onClick={() => setCount(count + 1)}>Outer</button>',
        '      <Inner setCount={setCount} />',
        '    </div>',
        '  );',
        '}',
        '',
      ].join('\n'),
    });

    try {
      const report = await scanProject({ root: project.root, clock: FIXED_CLOCK });
      const inner = report.handlers.find((handler) =>
        handler.expression.includes('setCount(1)'),
      );
      const outer = report.handlers.find((handler) =>
        handler.expression.includes('count + 1'),
      );

      expect(inner?.effects).toEqual([]);
      expect(outer?.effects.some((effect) => effect.kind === 'state-update')).toBe(
        true,
      );
    } finally {
      project.cleanup();
    }
  });
});

describe('adversarial evidence bounds', () => {
  it('bounds syntax-error evidence and never leaks a secret at the cut', async () => {
    const line = `const broken = ;${'a'.repeat(145)} password: 'supersecretvalue123'`;
    const project = makeTempProject({ 'src/Broken.tsx': `${line}\n` });

    try {
      const report = await scanProject({
        root: project.root,
        clock: FIXED_CLOCK,
      });
      const finding = report.findings.find(
        (candidate) => candidate.category === 'syntax-error',
      );
      expect(finding).toBeDefined();
      expect(finding?.evidence.length).toBeLessThanOrEqual(180);
      expect(finding?.evidence).not.toContain('supers');
      const serialized = JSON.stringify(report);
      expect(serialized).not.toContain('supersecretvalue123');
      expect(serialized.length).toBeLessThan(50_000);
    } finally {
      project.cleanup();
    }
  });
});

describe('syntax errors', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('syntax-errors');
  });

  it('reports confirmed syntax errors with file and line', () => {
    expect(report.summary.filesWithSyntaxErrors).toBe(1);
    expect(report.parseErrors.length).toBeGreaterThan(0);
    expect(report.parseErrors[0]).toMatchObject({
      file: 'src/Broken.tsx',
      line: 2,
    });
    expect(report.findings).toContainEqual(
      expect.objectContaining({
        category: 'syntax-error',
        file: 'src/Broken.tsx',
        line: 2,
        confidence: 'high',
      }),
    );
  });

  it('reports 1-based columns for syntax errors', () => {
    const parseError = report.parseErrors.find(
      (error) => error.file === 'src/Broken.tsx',
    );
    expect(parseError).toBeDefined();
    const source = fs.readFileSync(
      path.join(fixturePath('syntax-errors'), 'src', 'Broken.tsx'),
      'utf8',
    );
    const line = source.split(/\r?\n/)[(parseError?.line ?? 1) - 1] ?? '';
    expect(line[(parseError?.column ?? 0) - 1]).toBe(';');
  });

  it('keeps scanning other files in a project with syntax errors', () => {
    expect(report.summary.filesParsed).toBe(2);
    const working = report.handlers.find((handler) => handler.file === 'src/Working.tsx');
    expect(working?.status).toBe('connected');
  });
});

describe('potentially unused API helpers', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await scanFixture('unused-helper');
  });

  it('flags unreferenced helpers with category and evidence without claiming they are dead', () => {
    expect(report.findings).toHaveLength(2);
    for (const finding of report.findings) {
      expect(finding.category).toBe('api-helper-potentially-unused');
      expect(finding.file).toBe('src/api/weather.ts');
      expect(finding.explanation).toContain('may be unused');
      expect(finding.limitations.length).toBeGreaterThan(0);
    }
    expect(report.findings.map((finding) => finding.evidence).join(' ')).toContain(
      'fetchWeather',
    );
    expect(report.findings.map((finding) => finding.evidence).join(' ')).toContain(
      'fetchLocalForecast',
    );
  });

  it('uses lower confidence for exported helpers and higher for local ones', () => {
    const exported = report.findings.find((finding) =>
      finding.evidence.includes('fetchWeather'),
    );
    const local = report.findings.find((finding) =>
      finding.evidence.includes('fetchLocalForecast'),
    );
    expect(exported?.confidence).toBe('low');
    expect(local?.confidence).toBe('medium');
  });

  it('does not flag a helper referenced by a handler', () => {
    const flaggedNames = report.findings.map((finding) => finding.evidence).join(' ');
    expect(flaggedNames).not.toContain('fetchForecast(');
    expect(report.handlers[0]?.status).toBe('connected');
    expect(report.handlers[0]?.chain).toContain('fetchForecast');
  });
});
