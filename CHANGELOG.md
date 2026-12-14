# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

> The `0.1.0` entry below is a staged release candidate. It has **not** been
> published to npm or tagged.

### Added

- Handler detection now covers `onChange`, `onInput`, `onKeyDown`, `onKeyUp`,
  `onBlur`, `onFocus`, `onMouseEnter`, `onMouseLeave`, `onPointerDown`, and
  `onPointerUp` in addition to `onClick` and `onSubmit`, using the existing
  tracing, effect-classification, and confidence pipeline.
- Tests for every additional event across inline, local, `useCallback`,
  imported, and aliased handlers, plus empty, unresolved, no-effect, duplicate,
  native-element, and custom-component cases.

### Changed

- Repository metadata points at the public GitHub repository, and the package
  author is `lleolloke`.
- Handler discovery applies the same rules to all supported events; a non-empty
  handler is still classified by its observed effects, never connected by
  default.
- Finding IDs now include the handler or syntax-error column. Distinct findings
  that share a file and line are preserved; exact duplicates still deduplicate.

### Fixed

- Redaction masks escaped-quote values, `Cookie`/`Set-Cookie`/`X-Auth-Token`
  headers, and unterminated PEM blocks. PEM redaction is linear-time.
- Report excerpts are length-bounded and redacted before truncation.
- Locally shadowed `fetch`, `alert`, `router`, and `axios` identifiers are no
  longer reported as real effects.
- Pages Router API `index` files normalize to the directory route.
- Negated `--include` patterns are rejected, discovery errors surface, and a
  zero-file scan exits `2` instead of reporting success.
- Text reports escape terminal control characters, and closed output pipes
  (`EPIPE`) exit cleanly.
- CI actions are pinned to full commit SHAs with timeouts and no persisted
  checkout credentials. `npm publish` refuses placeholder repository metadata
  and a pending author.

## [0.1.0] - 2026-12-13

### Added

- Read-only static analysis for React + TypeScript projects.
- Tracing from `onClick` and `onSubmit` handlers to global `fetch`, `axios`,
  local state setters, navigation, and dialogs.
- Findings for syntax errors, empty handlers, handlers with no statically
  observable effect, unresolved effects, and potentially unused API helpers.
- Next.js App Router and Pages Router route discovery with structural URL
  matching.
- Text and JSON report output, `--json` file output, confidence thresholds via
  `--fail-on`, and repeatable `--include`/`--exclude` globs.
- Automatic redaction of recognized credentials in report excerpts.
- Deterministic finding IDs and stable report ordering.
- Example React project under `examples/react-buttons`.

### Changed

- Exit codes now follow the documented contract: `0` for success, `1` for
  findings at or above the threshold, `2` for usage and operational errors.
- Syntax-error columns are 1-based, consistent with handler locations.
- Minimum supported Node.js version is 22.
- `bin.phantom` no longer has a leading `./`, avoiding an npm publish warning.

### Security

- Upgraded `zod` to 4.6.7+ and `ts-morph` to 28.0.0+, resolving all known
  production advisories reported by `npm audit`.
- Report excerpts redact authorization headers, bearer/basic tokens, API keys,
  password/secret fields, sensitive query parameters, and common token formats.

[Unreleased]: https://github.com/lleolloke/PHANTOM/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/lleolloke/PHANTOM/releases/tag/v0.1.0
