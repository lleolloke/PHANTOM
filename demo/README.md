# PHANTOM demo: release panel

A minimal React + TypeScript project with three `onClick` handlers that show
PHANTOM's three most useful signals:

| Control | Handler | PHANTOM result |
| --- | --- | --- |
| **Publish release** | `handlePublish` calls the imported `publishRelease` helper, which performs `fetch('/api/releases', { method: 'POST' })`. | Connected: HTTP POST plus two state updates. |
| **Archive project** | `handleArchive` has an empty body. | Empty handler, reported as a **high-confidence** finding. |
| **Reset status** | Inline `setStatus('Not published')`. | Connected: local state update. |

The empty handler is deliberate. It represents a control that renders but is not
wired to any behavior.

## Run it

From the repository root:

```bash
npm ci
npm run build
node dist/cli.js scan ./demo
```

Expected summary:

```text
Files     2 discovered · 2 parsed · 0 with syntax errors
Handlers  3 analyzed · 2 connected · 1 empty · 0 no effect · 0 unresolved
Findings  1 (1 high · 0 medium · 0 low)
```

Expected finding:

```text
1. [HIGH] Event handler is empty  (event-handler-empty)
   src/App.tsx:23
   Evidence: <button onClick={handleArchive}>
```

The command exits `1` because the default failure threshold is `high`. To print
the same report while exiting `0`:

```bash
node dist/cli.js scan ./demo --fail-on none
```

For machine-readable output:

```bash
node dist/cli.js scan ./demo --format json --fail-on none
```

## Make the finding disappear

Replace the empty handler body in `src/App.tsx` with a real request:

```ts
function handleArchive() {
  void fetch('/api/archive', { method: 'POST' });
}
```

Rebuild and scan again:

```bash
npm run build
node dist/cli.js scan ./demo
```

The empty-handler finding disappears, and the handler is reported as connected
to `fetch POST /api/archive`.

## Notes

- The project is scanned as source. It is not installed by the root
  `npm install`, and no bundler is required for the demo.
- PHANTOM is read-only: it never modifies the demo files, executes the React
  code, or performs the requests.
- This demo lives outside `examples/` on purpose. The existing CLI and package
  smoke tests require every source file under `examples/` to produce zero
  findings.
