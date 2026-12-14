import { describe, expect, it } from 'vitest';
import { truncate } from '../src/core/events.js';
import { REDACTED, redactSensitiveText } from '../src/core/redact.js';
import { renderTextReport } from '../src/core/report.js';
import { scanFixture } from './helpers.js';

// Deliberately fake values used by the sensitive-handlers fixture. They exist
// only to prove redaction works and do not grant access to any real service.
const SECRETS = [
  'sk-live-SUPERSECRET-1234567890',
  'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',
  'api-key-abcdefghijklmnop',
  'hunter2',
  'super-secret-value',
  'escapedsecret',
  'cookiesecret123',
  'setcookiesecret456',
  'xauthsecret789',
  'secretbody',
];

describe('secret redaction in reports', () => {
  it('never includes recognized secrets in JSON or text output', async () => {
    const report = await scanFixture('sensitive-handlers');

    const json = JSON.stringify(report);
    const text = renderTextReport(report);

    for (const secret of SECRETS) {
      expect(json).not.toContain(secret);
      expect(text).not.toContain(secret);
    }

    expect(json).toContain(REDACTED);
    expect(text).toContain(REDACTED);
  });

  it('keeps structural request information while masking secret values', async () => {
    const report = await scanFixture('sensitive-handlers');

    const httpEffect = report.handlers
      .flatMap((handler) => handler.effects)
      .find((effect) => effect.kind === 'http');

    expect(httpEffect).toMatchObject({
      kind: 'http',
      source: 'fetch',
      method: 'POST',
      url: `/api/admin?token=${REDACTED}&limit=5`,
    });

    const serialized = JSON.stringify(report);
    expect(serialized).toContain('limit=5');
    expect(serialized).toContain('/api/admin');
    expect(serialized).toContain("method: 'POST'");
  });

  it('redacts finding evidence from JSX attributes', async () => {
    const report = await scanFixture('sensitive-handlers');
    const finding = report.findings.find(
      (candidate) => candidate.category === 'event-handler-empty',
    );

    expect(finding).toBeDefined();
    expect(finding?.evidence).toContain(`data-token="${REDACTED}"`);
    expect(finding?.evidence).not.toContain('ghp_');
  });
});

describe('redactSensitiveText', () => {
  it('masks authorization headers and bearer tokens', () => {
    expect(
      redactSensitiveText(
        "fetch('/api', { headers: { Authorization: 'Bearer abcdef1234567890' } })",
      ),
    ).toBe(
      `fetch('/api', { headers: { Authorization: '${REDACTED}' } })`,
    );
    expect(redactSensitiveText('Authorization: Bearer abcdef1234567890')).toBe(
      `Authorization: Bearer ${REDACTED}`,
    );
  });

  it('masks sensitive field names in objects and JSX attributes', () => {
    expect(redactSensitiveText("password: 'hunter2'")).toBe(
      `password: '${REDACTED}'`,
    );
    expect(redactSensitiveText('apiKey: "abcd1234efgh5678"')).toBe(
      `apiKey: "${REDACTED}"`,
    );
    expect(redactSensitiveText('data-secret="value-1234"')).toBe(
      `data-secret="${REDACTED}"`,
    );
  });

  it('masks sensitive query parameters but keeps other parameters', () => {
    expect(
      redactSensitiveText('/api/users?access_token=abc123&page=2&api_key=xyz'),
    ).toBe(`/api/users?access_token=${REDACTED}&page=2&api_key=${REDACTED}`);
  });

  it('masks common token formats', () => {
    const cases = [
      'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',
      'AKIAIOSFODNN7EXAMPLE',
      'sk_live_abcdefghijklmnop',
      'xoxb-1234567890-abcdefghij',
      'AIzaSyA1234567890abcdefghijklmnopqrstuv',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature1234567890',
      'npm_abcdefghijklmnopqrstuvwxyz0123456789',
    ];

    for (const token of cases) {
      const redacted = redactSensitiveText(`const value = '${token}';`);
      expect(redacted).not.toContain(token);
      expect(redacted).toContain(REDACTED);
    }
  });

  it('masks URL credentials and private key material', () => {
    expect(
      redactSensitiveText('https://admin:hunter2@example.com/api'),
    ).toBe(`https://admin:${REDACTED}@example.com/api`);
    expect(
      redactSensitiveText('-----BEGIN RSA PRIVATE KEY-----\nabc'),
    ).toContain('[REDACTED PRIVATE KEY]');
    expect(
      redactSensitiveText(
        '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END PRIVATE KEY-----',
      ),
    ).toBe('[REDACTED PRIVATE KEY]');
  });

  it('does not stop at an escaped quote inside a secret value', () => {
    const redacted = redactSensitiveText('password: "prefix\\"escapedsecret"');
    expect(redacted).toBe(`password: "${REDACTED}"`);
    expect(redacted).not.toContain('escapedsecret');
  });

  it('masks cookie, set-cookie, and custom auth-token headers', () => {
    const redacted = redactSensitiveText(
      "headers: { Cookie: 'sessionid=cookiesecret123', 'Set-Cookie': 'token=setcookiesecret456', 'X-Auth-Token': 'xauthsecret789' }",
    );
    for (const secret of [
      'cookiesecret123',
      'setcookiesecret456',
      'xauthsecret789',
    ]) {
      expect(redacted).not.toContain(secret);
    }
    expect(redacted).toContain(REDACTED);
  });

  it('drops an unterminated private key through the end of the excerpt', () => {
    const redacted = redactSensitiveText(
      'before -----BEGIN PRIVATE KEY-----secretbody after',
    );
    expect(redacted).toBe('before [REDACTED PRIVATE KEY]');
    expect(redacted).not.toContain('secretbody');
  });

  it('redacts an unterminated PEM block in linear time', () => {
    const input = `prefix ${'a'.repeat(500_000)} -----BEGIN PRIVATE KEY-----${'b'.repeat(500_000)}`;
    const started = performance.now();
    const redacted = redactSensitiveText(input);
    const elapsed = performance.now() - started;

    expect(redacted).not.toContain('b'.repeat(64));
    expect(elapsed).toBeLessThan(5_000);
  });

  it('redacts before truncating so a boundary secret cannot leak partially', () => {
    const value = `${'a'.repeat(160)} password: 'supersecretvalue123'`;
    const result = truncate(value);

    expect(result.length).toBeLessThanOrEqual(180);
    expect(result).not.toContain('superse');
    expect(result).toContain('[REDACT');
  });

  it('is idempotent', () => {
    const once = redactSensitiveText(
      "fetch('/api?token=abc123', { headers: { Authorization: 'Bearer xyz789012345' } })",
    );
    expect(redactSensitiveText(once)).toBe(once);
  });

  it('does not redact unrelated structural code', () => {
    const code =
      "fetch('/api/users', { method: 'POST', body: JSON.stringify({ tokenCount: '5', note: 'ok' }) })";
    expect(redactSensitiveText(code)).toBe(code);
  });
});
