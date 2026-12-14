# PHANTOM example: React buttons

Minimal React + TypeScript project with two event handlers:

- **Refresh from API** calls `loadTodos()` from `src/api/client.ts`, which
  performs a `fetch('/api/todos')` request. PHANTOM follows the import and
  marks the handler as connected.
- **Clear list** updates local state with `setTodos([])`. PHANTOM recognizes
  the state setter as an effect.

Run PHANTOM from the repository root:

```bash
node dist/cli.js scan ./examples
```

The project is not installed or built by the root `npm install`; it exists so
the documented scan command has real input and exits with code 0.
