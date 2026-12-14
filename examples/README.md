# Examples

A small runnable React + TypeScript project used by the documentation and by
the packaging smoke test.

```bash
# from the repository root
npm run build
node dist/cli.js scan ./examples
```

Expected result: two `onClick` handlers, both connected (a cross-file `fetch`
helper and a local state update), and no findings. The scan is read-only.

`examples/react-buttons` is not a workspace package; it is excluded from the
root install and is only scanned as source.

For a demo that intentionally reports a disconnected handler, see
[`../demo`](../demo/README.md). It lives outside `examples/` so the zero-findings
smoke checks above remain meaningful.
