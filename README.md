# PHANTOM

**Static UI-to-API tracing for React + TypeScript.**

Find empty handlers, controls with no statically observable effect, and API
helpers that appear unused — without running your app.

PHANTOM is a read-only static analyzer for React and TypeScript projects. It
follows supported JSX event handlers (`onClick`, `onSubmit`, `onChange`,
`onInput`, `onKeyDown`, `onKeyUp`, `onBlur`, `onFocus`, `onMouseEnter`,
`onMouseLeave`, `onPointerDown`, and `onPointerUp`) through local and imported
functions to recognized `fetch` or Axios requests, state updates, navigation,
and dialogs.
It reports handlers that are empty, have no statically observable effect, or
cannot be resolved, plus API helpers that appear unused and Next.js route/URL
mismatches. PHANTOM never executes your project, so every result is a review
signal rather than proof of runtime behavior.

> **Status:** PHANTOM 0.1.0 is an early release. It is **not yet published to
> npm**; install from source below. Requires **Node.js 22+**.

[Demo](demo/README.md) · [Quick start](#quick-start) · [CLI](#cli-reference) ·
[JSON](#json-report) · [Limitations](#known-limitations) ·
[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) ·
[Changelog](CHANGELOG.md)

---

## Why PHANTOM

PHANTOM is useful when you want a fast static map of what your UI controls
actually reach:

- Find buttons, forms, inputs, and custom controls whose supported event
  handlers are empty or have no recognized effect.
- See which handlers reach a `fetch` or Axios request, directly or through a
  local or imported helper.
- Find API helper functions that have no references in the scanned files.
- Compare Next.js App Router and Pages Router files with request URLs.
- Run it in a terminal or CI without instrumenting the app, starting a server,
  or executing project code.

PHANTOM is a review aid, not a runtime monitor or a test replacement. A
connected handler can still fail at runtime, and an unresolved handler can still
work by a path PHANTOM cannot see.

---

## Quick start

### From source (current installation path)

```bash
git clone https://github.com/lleolloke/PHANTOM.git
cd PHANTOM
npm ci
npm run build
node dist/cli.js scan ./demo
```

The demo contains one deliberately empty handler, so this command reports one
high-confidence finding and exits `1`. To print the same report while exiting
`0`:

```bash
node dist/cli.js scan ./demo --fail-on none
```

### Existing checkout

```bash
npm ci
npm run build
node dist/cli.js scan ./your-project
```

### Optional global command

After building a checkout, `npm link` exposes the `phantom` command:

```bash
npm link
phantom scan ./demo
```

### When the package is published

These commands will work after the first npm release. They are not available
yet.

```bash
npm install -g phantom-static-analysis
phantom scan ./your-project
```

If you do not want the lifecycle build during `npm ci`, use
`npm ci --ignore-scripts` and run `npm run build` explicitly.

---

## See the demo

The reproducible demo lives in [`demo/`](demo/README.md). It has three handlers:

| Control | Handler | PHANTOM result |
| --- | --- | --- |
| **Publish release** | `handlePublish` calls the imported `publishRelease` helper, which performs `fetch('/api/releases', { method: 'POST' })`. | Connected: HTTP POST plus two state updates. |
| **Archive project** | `handleArchive` has an empty body. | Empty handler, reported as a **high-confidence** finding. |
| **Reset status** | Inline `setStatus('Not published')`. | Connected: local state update. |

Run it from the repository root:

```bash
node dist/cli.js scan ./demo
```

Output from that command, with the version banner, absolute project path, and
generation timestamp omitted:

```text
Files     2 discovered · 2 parsed · 0 with syntax errors
Routes    0
Handlers  3 analyzed · 2 connected · 1 empty · 0 no effect · 0 unresolved
Findings  1 (1 high · 0 medium · 0 low)

Routes
  (no Next.js routes detected)

Handlers
  src/App.tsx:22                     <button> onClick       connected: state update setStatus(), fetch POST /api/releases, state update setStatus() via handlePublish → publishRelease
  src/App.tsx:23                     <button> onClick       empty
  src/App.tsx:24                     <button> onClick       connected: state update setStatus()

Findings

  1. [HIGH] Event handler is empty  (event-handler-empty)
     src/App.tsx:23
     Evidence: <button onClick={handleArchive}>
```

The default failure threshold is `high`, so the scan exits `1`. Use
`--fail-on none` to keep the report and exit `0`, or follow the instructions in
[`demo/README.md`](demo/README.md) to wire the empty handler to a real request
and see the finding disappear.

The zero-finding scan fixture under [`examples/`](examples/README.md) is also
available:

```bash
node dist/cli.js scan ./examples
```

---

## How to read a result

PHANTOM reports **signals**, not runtime defects. Start with the status and
confidence, then inspect the evidence.

| Handler status | Meaning | Suggested action |
| --- | --- | --- |
| `connected` | At least one recognized effect was found: an HTTP request, state update, navigation, or dialog. | Inspect the reported chain if the result matters. |
| `empty` | The handler body is empty, including `() => {}`, `() => undefined`, or an empty `useCallback` body. | Confirm whether the control is intentionally inert. |
| `no-observable-effect` | No recognized effect was found. The handler may still log, dispatch, or call code PHANTOM cannot recognize. | Check the handler before treating it as disconnected. |
| `unresolved` | The handler calls something PHANTOM cannot resolve statically, such as a prop callback or external package. | Treat this as a question, **not** evidence that the control is broken. |

Confidence is a separate signal:

- **High** findings are the strongest static observations, such as an empty
  handler or a confirmed syntax error.
- **Medium** findings need review: no recognized effect, or a local API helper
  with no references.
- **Low** findings are prompts to investigate: unresolved calls or exported API
  helpers that may be used outside the scan.

The most important boundaries:

- PHANTOM does not execute project code or prove runtime behavior.
- Only the supported JSX event attributes listed under
  [Handlers and tracing](#handlers-and-tracing) are analyzed. Other event props,
  render props, and imperative listeners are not.
- HTTP recognition is shape-based; custom API clients and wrappers are not
  recognized.
- A control with no supported event handler is not judged.
- Dynamic imports, computed property access, and dependency injection can hide
  real connections.

See [Known limitations](#known-limitations) for the complete list.

---

## What PHANTOM detects

### Findings

| Category | Confidence | Meaning |
| --- | --- | --- |
| `syntax-error` | high | A confirmed TypeScript/JavaScript syntax error. Scanning continues on a best-effort basis. |
| `event-handler-empty` | high | A supported JSX event handler with an empty body (`() => {}`, `() => undefined`, or a `useCallback` wrapping one). |
| `event-handler-no-observable-effect` | medium | A handler with no recognized HTTP call, state update, navigation, or dialog. It may still log or call unrecognized code. |
| `event-handler-effect-unresolved` | low | A handler calls something PHANTOM cannot resolve statically (props, external packages, indirect dispatch). **Not evidence that the control is broken.** |
| `api-helper-potentially-unused` | medium (local) / low (exported) | A top-level function performs an HTTP request and has no name-based references in the scanned files. |

Every finding includes: stable ID, category, file, line, evidence snippet,
explanation, confidence, and limitations.

### Handlers and tracing

PHANTOM analyzes these JSX event attributes on native elements and custom
components (`<Button onClick={...}>`):

`onClick`, `onSubmit`, `onChange`, `onInput`, `onKeyDown`, `onKeyUp`, `onBlur`,
`onFocus`, `onMouseEnter`, `onMouseLeave`, `onPointerDown`, and `onPointerUp`.

Starting from the handler expression it follows:

1. Inline arrow/function bodies.
2. Identifiers resolved to local declarations.
3. `useCallback(...)` wrappers.
4. Imported functions from other scanned files (named, default, and namespace
   imports).
5. Named local helper functions called by the handler.

It stops at a depth limit, tracks visited functions to avoid loops, and never
follows code inside `node_modules`.

A handler is **connected** when tracing finds at least one recognized effect:

- `fetch(...)` and `window.fetch(...)`, including a literal `method` option.
- `axios(...)`, `axios.get/post/put/patch/delete/head/options`,
  `axios.request(...)`, aliased axios imports, and named method imports.
- Local state setters from `useState`/`useReducer`, plus `this.setState`.
- Navigation: `navigate(...)`, `redirect(...)`, `router.push/replace`,
  `history.pushState/replaceState`, `window.location.assign/replace`, and
  `window.open(...)`.
- Dialogs: `alert`, `confirm`, `prompt`.

**A control is never flagged merely because its handler does not directly
contain `fetch` or Axios.** If a helper called by the handler reaches HTTP, the
handler is connected. If the handler updates local state, it is connected. Only
handlers with no recognizable effect at all get a medium-confidence signal, and
unresolved calls get a low-confidence signal.

### Next.js routes

Detected by path convention:

| Kind | Pattern | Route |
| --- | --- | --- |
| `app-api` | `app/**/route.{ts,tsx,js,jsx}` | Directory path, route groups removed |
| `app-page` | `app/**/page.{ts,tsx,js,jsx}` | Directory path, route groups removed |
| `pages-api` | `pages/api/**/*.{ts,tsx,js,jsx}` | File path, `index` removed |
| `pages-page` | `pages/**/*.{ts,tsx,js,jsx}` except `_app`/`_document` | File path, `index` removed |

Exported `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS` functions
are read from App Router `route` files.

Relative request URLs are matched structurally against discovered API routes,
including dynamic segments such as `[id]` and `[...slug]`. Absolute URLs are
never matched against local routes. A template URL such as `` `/api/users/${id}` ``
is displayed as `/api/users/*` for matching.

### Potentially unused API helpers

A top-level function is flagged when:

1. It directly contains a `fetch`/Axios call (calls inside nested callbacks are
   not attributed to it).
2. It is not in an API route file.
3. It is not a component (`PascalCase`) or a hook (`useX`).
4. It contains no JSX.
5. Its name has zero references elsewhere in the scanned files.

Exported helpers are reported at low confidence because they may be consumed by
another package, a test, or code outside the scanned directory. Local helpers
are reported at medium confidence.

---

## Usage

From a checkout, use the built CLI directly:

```bash
node dist/cli.js scan ./project
```

If you ran `npm link`, the same command is available as `phantom scan
./project`.

Write a JSON report:

```bash
node dist/cli.js scan ./project --json report.json
```

Machine-readable stdout, with no text mixed in:

```bash
node dist/cli.js scan ./project --format json
```

Use in CI:

```bash
node dist/cli.js scan ./project --fail-on medium --format json --json phantom-report.json
```

### CLI reference

| Option | Description |
| --- | --- |
| `--json [path]` | Write the JSON report. Without a path, writes `phantom-report.json` in the current directory. |
| `--format <text\|json>` | Stdout format. Defaults to `text`. |
| `--fail-on <none\|low\|medium\|high>` | Minimum confidence that causes exit code 1. Defaults to `high`. |
| `--include <glob>` | Extra include glob, repeatable. Additive: it cannot narrow the scan root. |
| `--exclude <glob>` | Extra exclude glob, repeatable. |
| `--debug` | Print stack traces for unexpected errors. |
| `-v, --version` | Print the version. |
| `-h, --help` | Print help. |

`--include` globs are appended to the built-in `**/*.{ts,tsx,js,jsx}` pattern.
They add files; they never restrict the scan. Use `--exclude` to remove files.
Negated include patterns (`!…`) are rejected with exit code `2` instead of
silently filtering the scan. Discovery never reads outside the scan root.

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success: help, version, or a scan with no finding at or above the `--fail-on` threshold. |
| `1` | The scan completed with findings at or above the threshold. |
| `2` | Invalid arguments, unknown command or option, unreadable project directory, a scan that discovers no source files, or another operational/internal error. |

A missing `<path>`, an unknown option, an unknown command, or a directory with
no discoverable source files exits with `2`, so CI cannot mistake a mistyped
command or an empty scan for a successful findings result.

### Default exclusions

`node_modules`, `dist`, `build`, `out`, `output`, `.next`, `.nuxt`,
`.svelte-kit`, `.output`, `.vercel`, `.turbo`, `.cache`, `.parcel-cache`,
`coverage`, `.git`, `vendor`, `tmp`, `temp`, `__generated__`, `generated`,
`*.d.ts`, `*.min.js`, `*.min.ts`, `*.generated.*`, `*.gen.*`,
`*.tsbuildinfo`.

Add more with `--exclude '**/storybook-static/**'`.

---

## JSON report

Reports are validated with Zod before output and passed through secret
redaction. A representative shape:

```json
{
  "schemaVersion": 1,
  "tool": { "name": "phantom", "version": "0.1.0" },
  "projectRoot": "/work/acme-app",
  "generatedAt": "2026-01-01T00:00:00.000Z",
  "summary": {
    "filesDiscovered": 12,
    "filesParsed": 12,
    "filesWithSyntaxErrors": 0,
    "findingCount": 1,
    "findingsByCategory": {
      "syntax-error": 0,
      "event-handler-empty": 1,
      "event-handler-no-observable-effect": 0,
      "event-handler-effect-unresolved": 0,
      "api-helper-potentially-unused": 0
    },
    "findingsByConfidence": { "high": 1, "medium": 0, "low": 0 },
    "handlersByStatus": {
      "connected": 4,
      "empty": 1,
      "no-observable-effect": 0,
      "unresolved": 0
    },
    "routeCount": 3
  },
  "files": [{ "path": "src/App.tsx", "parsed": true, "syntaxErrorCount": 0 }],
  "routes": [
    {
      "file": "app/api/todos/route.ts",
      "kind": "app-api",
      "route": "/api/todos",
      "methods": ["GET", "POST"]
    }
  ],
  "handlers": [
    {
      "file": "src/App.tsx",
      "line": 12,
      "column": 15,
      "element": "button",
      "event": "onClick",
      "expression": "() => {}",
      "elementText": "<button onClick={() => {}}>",
      "status": "empty",
      "chain": [],
      "effects": [],
      "unresolvedCalls": [],
      "limitations": ["..."]
    }
  ],
  "findings": [
    {
      "id": "PHANTOM-0123456789ab",
      "category": "event-handler-empty",
      "title": "Event handler is empty",
      "file": "src/App.tsx",
      "line": 12,
      "evidence": "<button onClick={() => {}}>",
      "explanation": "...",
      "confidence": "high",
      "limitations": ["..."]
    }
  ],
  "parseErrors": [],
  "limitations": ["..."]
}
```

Finding IDs are deterministic for the same category, file, line, column, title,
and key, so repeated scans of unchanged code produce stable, deduplicated IDs.

---

## Report contents and privacy

Reports are meant to be reviewed and can be uploaded as CI artifacts, but they
are **not guaranteed to be free of sensitive data**.

Every handler and finding includes a short source excerpt (`expression`,
`elementText`, `callText`, or `evidence`) so a reader can understand a signal
without opening the file. Those excerpts can contain credentials that happen to
live in JSX attributes, `fetch` options, or helper bodies.

PHANTOM automatically redacts recognized secret values in both text and JSON
output, after collapsing whitespace and before truncating excerpts:

- `Authorization` and `Proxy-Authorization` header values.
- `Cookie`, `Set-Cookie`, and `X-Auth-Token` header values.
- Quoted values that contain escaped quotes; the whole value is masked instead
  of stopping at the first escape.
- `Bearer` and `Basic` tokens.
- Object or JSX fields named `password`, `passwd`, `pwd`, `secret`, `token`,
  `accessToken`, `apiKey`/`api_key`, `clientSecret`, `privateKey`, `sessionId`,
  `signature`, and similar.
- Sensitive query parameters such as `token`, `access_token`, `api_key`,
  `password`, and `signature`.
- Common token formats: GitHub, GitLab, AWS, npm, Stripe, Slack, Google, JWTs,
  and SendGrid.
- URL-embedded credentials (`https://user:password@host`).
- Recognized complete PEM private-key blocks. An unterminated block is masked
  through the end of the excerpt so a partial key body is never emitted.

Excerpts are length-bounded, and redaction runs before truncation so a secret
that crosses the cutoff cannot leak a fragment.

Redaction is pattern-based. It intentionally preserves structural information —
URLs, HTTP methods, parameter names, and non-sensitive query parameters — and it
cannot catch every possible secret, for example an opaque value stored in a field
with an unrecognized name. **Review a report before publishing it.** In this
repository, `phantom-report.json` is ignored by `.gitignore`; add it to your own
project's `.gitignore` if you write reports there. `projectRoot` records the
absolute scan path.

The analyzer has no telemetry and makes no network requests. Scanned files are
never uploaded anywhere.

---

## Known limitations

PHANTOM is deliberately conservative, but static analysis has hard edges:

- **Runtime behavior is not proven.** A connected handler can still fail at
  runtime; an unresolved handler can still work.
- **Supported JSX events only.** Analysis covers the twelve event attributes
  listed in [Handlers and tracing](#handlers-and-tracing). Other events, render
  props, imperative listeners, and event delegation are out of scope.
- **Unbound controls are not judged.** A `<button>` without a supported handler
  may rely on form submission, a parent listener, or third-party wiring.
- **HTTP recognition is shape-based.** It recognizes `fetch`/axios call shapes,
  including calls reached through local or imported helpers in scanned files.
  External API clients, generated SDKs, GraphQL clients, and hook wrappers such
  as `useSWR`/React Query are not recognized as HTTP.
- **Indirection is a limitation.** Dynamic imports, computed property access,
  higher-order functions, dependency injection, and `obj.method` handlers can
  hide real connections.
- **Callbacks are best-effort.** Inline callbacks passed to other functions are
  followed for safety, but PHANTOM cannot confirm the receiving function invokes
  them.
- **Route detection is path-based.** It does not read `next.config`, custom
  rewrites, middleware, or non-Next routers. Any directory literally named
  `app`/`pages` can be misread.
- **Reference counting is name-based and top-level-only.** Same-named symbols can
  mask unused helpers; helpers used only outside the scan scope can be flagged.
  Exported helpers therefore get low confidence.
- **Syntax errors degrade the file.** Confirmed parse errors are reported, but
  findings in that file may be incomplete or inaccurate.
- **Performance scales with scanned files.** Only syntactic diagnostics are
  requested, and the project's own tsconfig is intentionally ignored.
- **Type resolution is limited to scanned files plus dependency metadata.**
  PHANTOM uses a standalone ts-morph project. It resolves imports through
  ts-morph's module resolution, including dependency package metadata and type
  declarations, but it never analyzes dependency source, and it does not use your
  project's `tsconfig` path aliases. Imports that only resolve through `paths`
  may be reported as unresolved.
- **Symbolic links are not followed.** A symlinked source file or directory is
  skipped, so a monorepo that links packages with `npm link` or workspaces may
  scan fewer files than expected. Scan the real path instead.
- **No minimal-report mode in 0.1.0.** Every report includes short excerpts,
  redacted where recognized. If you need to share a report publicly and excerpts
  are a concern, review it first; a mode that omits excerpts is a candidate for
  a later release.
- **No autofix.** PHANTOM never modifies, deletes, or rewrites scanned source
  files.

Non-goals for this milestone: dashboards, cloud services, automatic repair, and
runtime instrumentation.

---

## Project status and roadmap

- **Version:** `0.1.0`, an early pre-1.0 release.
- **Distribution:** source only; not yet published to npm.
- **Runtime:** Node.js 22+.
- **Report contract:** JSON reports are versioned with `schemaVersion: 1` and
  validated before output.
- **CI:** tests run on Node 22 and 24 on Ubuntu and Windows.

Near-term priorities, not dated commitments:

1. Publish `0.1.0` to npm once the release checks pass.
2. Evaluate a minimal-report mode that omits source excerpts, as noted in
   [Known limitations](#known-limitations).
3. Continue adding regression fixtures for false positives and false negatives.

See [CHANGELOG.md](CHANGELOG.md) for shipped changes.

---

## Development and tests

```bash
npm ci
npm run typecheck   # strict TypeScript
npm test            # Vitest
npm run build       # emit dist/
npm run check       # typecheck + tests + build + CLI smoke tests
```

Fixtures live in `test/fixtures/` and cover every detection rule plus
false-positive guards:

| Fixture | Covers |
| --- | --- |
| `connected-fetch` | Button → local function → `fetch`, plus a state update. No findings. |
| `connected-helper` | Button → imported helper → `fetch`. Cross-file tracing. No findings. |
| `empty-handler` | Empty inline handler and empty `useCallback` handler. Two high findings. |
| `form-submit` | `<form onSubmit>` → axios `POST` and an `onChange` state update. No findings. |
| `extended-events` | All ten additional event attributes, including inline, local, imported, aliased, and `useCallback` handlers; empty, unresolved, and no-effect cases; native and custom elements. |
| `valid-buttons` | State-update handler, `useCallback` fetch, and an unbound button. No findings. |
| `unresolved-handler` | `props.onSave` handler and a dynamic `import()`. Low-confidence unresolved findings, no high/medium claims. |
| `no-effect-handler` | Logging-only and compute-only handlers. Medium-confidence no-effect findings. |
| `http-variants` | axios aliases/named imports/request config, fetch options, navigation, dialogs, constant URLs. No findings. |
| `unused-helper` | Unreferenced exported and local API helpers; a used helper is not flagged. |
| `syntax-errors` | Confirmed syntax error on a known line while another file is still analyzed. |
| `next-routes` | App Router and Pages Router pages/API routes, route groups, dynamic segments, `index` normalization, URL matching. |
| `exclusions` | `node_modules`, `dist`, `.next`, generated files and `.d.ts` are skipped; `.js`/`.jsx` are included. |
| `sensitive-handlers` | Credentials in JSX attributes, escaped quotes, cookie/auth headers, query strings, bodies, and incomplete PEM blocks are absent from text and JSON reports. |
| `shadowed-effects` | Locally shadowed `fetch` (including an imported `fetch`), `alert`, `router`, and `axios` are not reported as real effects. |
| `same-line-handlers` | Two distinct empty handlers on the same line keep distinct finding IDs. |

The suite also verifies report schema validity, unique and deterministic finding
IDs, CLI JSON output, JSON file writing, exit codes, invalid argument handling,
1-based syntax-error columns, bounded evidence, linear-time PEM redaction,
terminal control-character escaping, clean `EPIPE` handling, and secret
redaction.

Packaging is verified separately:

```bash
npm run test:package   # pack, install into an empty consumer, run the built CLI
npm run test:cli       # built CLI exit-code and output smoke tests
```

`npm publish` runs the release preflight and then `npm run check`. The preflight
refuses placeholder repository URLs and pending author values before a release.

CI runs the test suite on Node 22 and 24 on Ubuntu and Windows, audits production
and development dependencies, checks the packed tarball, installs it into a
clean consumer, and exercises the built CLI.

The demo under `demo/` intentionally produces one finding, so it is kept outside
`examples/`, which the CLI and package smoke tests require to produce zero
findings.

---

## Architecture

| Module | Responsibility |
| --- | --- |
| `src/cli.ts` | Commander command, output selection, exit codes. |
| `src/core/discovery.ts` | fast-glob file discovery and default exclusions. |
| `src/core/project.ts` | Standalone ts-morph project, syntactic diagnostics, parse errors. |
| `src/core/events.ts` | JSX supported-event binding extraction. |
| `src/core/http.ts` | `fetch` and Axios call recognition, URL/method extraction. |
| `src/core/trace.ts` | Effect tracing across inline, local, and imported functions. |
| `src/core/routes.ts` | Next.js route discovery and URL/route matching. |
| `src/core/unused.ts` | Potentially unused API helper detection. |
| `src/core/findings.ts` | Finding IDs, deduplication, deterministic ordering. |
| `src/core/scan.ts` | Read-only scan orchestration and report assembly. |
| `src/core/report.ts` | Human-readable terminal summary. |
| `src/core/report-schema.ts` | Zod validation of the JSON report. |
| `src/core/redact.ts` | Secret redaction for report excerpts. |

Library usage is also supported once the package is published (or linked from a
local checkout):

```ts
import { scanProject, renderTextReport } from 'phantom-static-analysis';

const report = await scanProject({ root: './project' });
console.log(renderTextReport(report));
```

---

## Contributing, security, and license

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, tests, fixtures, and
  pull-request expectations.
- Report security issues privately as described in [SECURITY.md](SECURITY.md).
- Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- See [CHANGELOG.md](CHANGELOG.md) for release history.
- PHANTOM is released under the [MIT License](LICENSE).
- Questions and bug reports: [GitHub Issues](https://github.com/lleolloke/PHANTOM/issues).
