# PHANTOM

**Static analysis for React + TypeScript projects that traces UI event handlers to HTTP calls and surfaces potentially disconnected functionality.**

PHANTOM answers questions like:

- Which buttons and forms actually reach a `fetch` or Axios request?
- Which handlers are empty or have no statically observable effect?
- Which API helper functions appear to be referenced by nothing?
- Which Next.js route files exist, and do request URLs line up with them?

> **PHANTOM is static analysis.** It parses source code, follows statically resolvable calls, and reports signals with confidence levels. It never executes your project and cannot prove runtime behavior. "Potentially unused" means exactly that.

---

## Installation

Requires **Node.js 22+** and npm 10+.

Once the package is published:

```bash
npm install -g phantom-static-analysis
phantom scan ./project
```

From a local checkout:

```bash
cd phantom
npm install          # installs dependencies and builds dist/
npm link             # optional: exposes the `phantom` command globally
phantom scan ./project
```

Without `npm link`:

```bash
node dist/cli.js scan ./project
```

For development:

```bash
npm run dev -- scan ./project
```

> **Repository:** This project lives at
> [github.com/leolloke/PHANTOM](https://github.com/leolloke/PHANTOM). The package
> author is `leolloke`. `npm run release:preflight` runs before every `npm publish`
> and refuses placeholder or pending metadata.

---

## Usage

```bash
phantom scan ./project
```

Readable terminal summary (default):

```text
PHANTOM 0.1.0 · static UI/API connectivity scan

Project   /work/acme-app
Generated 2026-01-01T00:00:00.000Z
Files     34 discovered · 34 parsed · 0 with syntax errors
Routes    4
Handlers  9 analyzed · 6 connected · 1 empty · 1 no effect · 1 unresolved
Findings  2 (1 high · 1 medium · 0 low)
...
```

Write a JSON report:

```bash
phantom scan ./project --json report.json
```

Machine-readable stdout, with no text mixed in:

```bash
phantom scan ./project --format json
```

Use in CI:

```bash
phantom scan ./project --fail-on medium --format json --json phantom-report.json
```

A runnable example lives in [`examples/react-buttons`](examples/react-buttons):

```bash
npm run build
phantom scan ./examples
```

It contains a cross-file `fetch` helper and a local state update, so both
handlers are reported as connected and the scan exits with code 0.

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

`node_modules`, `dist`, `build`, `out`, `output`, `.next`, `.nuxt`, `.svelte-kit`, `.output`, `.vercel`, `.turbo`, `.cache`, `.parcel-cache`, `coverage`, `.git`, `vendor`, `tmp`, `temp`, `__generated__`, `generated`, `*.d.ts`, `*.min.js`, `*.min.ts`, `*.generated.*`, `*.gen.*`, `*.tsbuildinfo`.

Add more with `--exclude '**/storybook-static/**'`.

---

## What PHANTOM detects

### Findings

| Category | Confidence | Meaning |
| --- | --- | --- |
| `syntax-error` | high | A confirmed TypeScript/JavaScript syntax error. Scanning continues on a best-effort basis. |
| `event-handler-empty` | high | An `onClick`/`onSubmit` handler with an empty body (`() => {}`, `() => undefined`, or a `useCallback` wrapping one). |
| `event-handler-no-observable-effect` | medium | A handler with no recognized HTTP call, state update, navigation, or dialog. It may still log or call unrecognized code. |
| `event-handler-effect-unresolved` | low | A handler calls something PHANTOM cannot resolve statically (props, external packages, indirect dispatch). **Not evidence that the control is broken.** |
| `api-helper-potentially-unused` | medium (local) / low (exported) | A top-level function performs an HTTP request and has no name-based references in the scanned files. |

Every finding includes: stable ID, category, file, line, evidence snippet, explanation, confidence, and limitations.

### Handlers and tracing

PHANTOM analyzes `onClick` and `onSubmit` on native elements and custom components (`<Button onClick={...}>`).

Starting from the handler expression it follows:

1. Inline arrow/function bodies.
2. Identifiers resolved to local declarations.
3. `useCallback(...)` wrappers.
4. Imported functions from other scanned files (named, default, and namespace imports).
5. Named local helper functions called by the handler.

It stops at a depth limit, tracks visited functions to avoid loops, and never follows code inside `node_modules`.

A handler is **connected** when tracing finds at least one recognized effect:

- `fetch(...)` and `window.fetch(...)`, including a literal `method` option.
- `axios(...)`, `axios.get/post/put/patch/delete/head/options`, `axios.request(...)`, aliased axios imports, and named method imports.
- Local state setters from `useState`/`useReducer`, plus `this.setState`.
- Navigation: `navigate(...)`, `redirect(...)`, `router.push/replace`, `history.pushState`, `window.location.*`, `window.open(...)`.
- Dialogs: `alert`, `confirm`, `prompt`.

**A button is never flagged merely because its handler does not directly contain `fetch` or Axios.** If a helper called by the handler reaches HTTP, the handler is connected. If the handler updates local state, it is connected. Only handlers with no recognizable effect at all get a medium-confidence signal, and unresolved calls get a low-confidence signal.

### Next.js routes

Detected by path convention:

| Kind | Pattern | Route |
| --- | --- | --- |
| `app-api` | `app/**/route.{ts,tsx,js,jsx}` | Directory path, route groups removed |
| `app-page` | `app/**/page.{ts,tsx,js,jsx}` | Directory path, route groups removed |
| `pages-api` | `pages/api/**/*.{ts,tsx,js,jsx}` | File path, `index` removed |
| `pages-page` | `pages/**/*.{ts,tsx,js,jsx}` except `_app`/`_document` | File path, `index` removed |

Exported `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS` functions are read from App Router `route` files.

Relative request URLs are matched structurally against discovered API routes, including dynamic segments such as `[id]` and `[...slug]`. Absolute URLs are never matched against local routes. A template URL such as `` `/api/users/${id}` `` is displayed as `/api/users/*` for matching.

### Potentially unused API helpers

A top-level function is flagged when:

1. It directly contains a `fetch`/Axios call (calls inside nested callbacks are not attributed to it).
2. It is not in an API route file.
3. It is not a component (`PascalCase`) or a hook (`useX`).
4. It contains no JSX.
5. Its name has zero references elsewhere in the scanned files.

Exported helpers are reported at low confidence because they may be consumed by another package, a test, or code outside the scanned directory. Local helpers are reported at medium confidence.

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

Finding IDs are deterministic for the same source, category, line, column, and key, so repeated scans are stable and deduplicated.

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
- Complete PEM private-key blocks. An unterminated block is masked through the
  end of the excerpt so a partial key body is never emitted.

Excerpts are length-bounded, and redaction runs before truncation so a secret
that crosses the cutoff cannot leak a fragment.

Redaction is pattern-based. It intentionally preserves structural information —
URLs, HTTP methods, parameter names, and non-sensitive query parameters — and it
cannot catch every possible secret, for example an opaque value stored in a field
with an unrecognized name. **Review a report before publishing it.**
`phantom-report.json` is gitignored by default, and `projectRoot` records the
absolute scan path.

PHANTOM has no telemetry and makes no network requests. Scanned files are never
uploaded anywhere.

---

## Tests and fixtures

```bash
npm run typecheck   # strict TypeScript
npm test            # Vitest
npm run build       # emit dist/
npm run check       # typecheck + tests + build
```

Fixtures live in `test/fixtures/` and cover every detection rule plus false-positive guards:

| Fixture | Covers |
| --- | --- |
| `connected-fetch` | Button → local function → `fetch`, plus a state update. No findings. |
| `connected-helper` | Button → imported helper → `fetch`. Cross-file tracing. No findings. |
| `empty-handler` | Empty inline handler and empty `useCallback` handler. Two high findings. |
| `form-submit` | `<form onSubmit>` → axios `POST`. No findings. |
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

The suite also verifies report schema validity, unique and deterministic finding IDs, CLI JSON output, JSON file writing, exit codes, invalid argument handling, 1-based syntax-error columns, bounded evidence, linear-time PEM redaction, terminal control-character escaping, clean `EPIPE` handling, and secret redaction.

Packaging is verified separately:

```bash
npm run test:package   # pack, install into an empty consumer, run the built CLI
npm run test:cli       # built CLI exit-code and output smoke tests
```

`npm publish` runs `npm run release:preflight` first. It refuses placeholder
repository URLs and pending author values before a release.

CI runs the test suite on Node 22 and 24 on Ubuntu and Windows, audits production and development dependencies, checks the packed tarball, installs it into a clean consumer, and exercises the built CLI.

---

## Known limitations

PHANTOM is deliberately conservative, but static analysis has hard edges:

- **Runtime behavior is not proven.** A connected handler can still fail at runtime; an unresolved handler can still work.
- **Only `onClick` and `onSubmit`** are analyzed. Other events, render props, imperative listeners, and event delegation are out of scope.
- **Unbound buttons are not judged.** A `<button>` without `onClick` may rely on form submission, a parent listener, or third-party wiring.
- **HTTP recognition is shape-based.** Custom API clients, wrappers around `fetch`/axios, generated SDKs, GraphQL clients, and `useSWR`/React Query hooks are not recognized as HTTP.
- **Indirection is a limitation.** Dynamic imports, computed property access, higher-order functions, dependency injection, and `obj.method` handlers can hide real connections.
- **Callbacks are best-effort.** Inline callbacks passed to other functions are followed for safety, but PHANTOM cannot confirm the receiving function invokes them.
- **Route detection is path-based.** It does not read `next.config`, custom rewrites, middleware, or non-Next routers. Any directory literally named `app`/`pages` can be misread.
- **Reference counting is name-based and top-level-only.** Same-named symbols can mask unused helpers; helpers used only outside the scan scope can be flagged. Exported helpers therefore get low confidence.
- **Syntax errors degrade the file.** Confirmed parse errors are reported, but findings in that file may be incomplete or inaccurate.
- **Performance scales with scanned files.** Only syntactic diagnostics are requested, and the project's own tsconfig is intentionally ignored.
- **Type resolution is limited to scanned files plus dependency metadata.** PHANTOM uses a standalone ts-morph project. It reads `package.json` and `.d.ts` files from `node_modules` to resolve imports, but it never analyzes dependency source, and it does not use your project's `tsconfig` path aliases. Imports that only resolve through `paths` may be reported as unresolved.
- **Symbolic links are not followed.** A symlinked source file or directory is skipped, so a monorepo that links packages with `npm link` or workspaces may scan fewer files than expected. Scan the real path instead.
- **No minimal-report mode in 0.1.0.** Every report includes short excerpts, redacted where recognized. If you need to share a report publicly and excerpts are a concern, review it first; a mode that omits excerpts is a candidate for a later release.
- **No autofix.** PHANTOM never modifies, deletes, or rewrites scanned source files.

Non-goals for this milestone: dashboards, cloud services, automatic repair, runtime instrumentation.

---

## Architecture

| Module | Responsibility |
| --- | --- |
| `src/cli.ts` | Commander command, output selection, exit codes. |
| `src/core/discovery.ts` | fast-glob file discovery and default exclusions. |
| `src/core/project.ts` | Standalone ts-morph project, syntactic diagnostics, parse errors. |
| `src/core/events.ts` | JSX `onClick`/`onSubmit` binding extraction. |
| `src/core/http.ts` | `fetch` and Axios call recognition, URL/method extraction. |
| `src/core/trace.ts` | Effect tracing across inline, local, and imported functions. |
| `src/core/routes.ts` | Next.js route discovery and URL/route matching. |
| `src/core/unused.ts` | Potentially unused API helper detection. |
| `src/core/findings.ts` | Finding IDs, deduplication, deterministic ordering. |
| `src/core/scan.ts` | Read-only scan orchestration and report assembly. |
| `src/core/report.ts` | Human-readable terminal summary. |
| `src/core/report-schema.ts` | Zod validation of the JSON report. |
| `src/core/redact.ts` | Secret redaction for report excerpts. |

Library usage is also supported:

```ts
import { scanProject, renderTextReport } from 'phantom-static-analysis';

const report = await scanProject({ root: './project' });
console.log(renderTextReport(report));
```

---

## License

MIT
