# Contributing to PHANTOM

Thanks for helping improve PHANTOM. This project is a read-only static-analysis
tool, so correctness, conservative claims, and report safety matter more than
feature volume.

## Before you start

- **Node.js 22 or newer** and npm 10 or newer.
- Use the issue tracker to discuss a new detection rule or a change to public
  CLI output before opening a large pull request.
- Security issues must not be reported in public issues. See
  [SECURITY.md](SECURITY.md).

> The repository is
> [github.com/lleolloke/PHANTOM](https://github.com/lleolloke/PHANTOM).
> Keep the `author` and repository metadata in `package.json` accurate.

## Local setup

```bash
git clone https://github.com/lleolloke/PHANTOM.git phantom
cd phantom
npm install          # also builds dist/ through the prepare script
npm run check        # typecheck + tests + build
```

If you do not want the lifecycle build, use `npm install --ignore-scripts` and
run `npm run build` explicitly.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev -- scan <path>` | Run the CLI from source with `tsx`. |
| `npm run typecheck` | Strict TypeScript check (no emit). |
| `npm test` | Vitest suite. |
| `npm run test:watch` | Vitest in watch mode. |
| `npm run build` | Emit `dist/` with `tsc`. |
| `npm run check` | Typecheck, tests, then build. |
| `npm run test:package` | Pack and install into an empty consumer, then run the CLI. |
| `npm run release:preflight` | Refuse publication while repository metadata is placeholder or the author is pending. |

## Tests and fixtures

Fixtures live in `test/fixtures/`. Each fixture is a miniature project that
exercises one rule or one false-positive guard. When you add a rule:

1. Add a fixture under `test/fixtures/<name>/`.
2. Add assertions to the matching `test/*.test.ts` file.
3. Confirm the fixture does **not** produce unrelated findings.
4. Run `npm run check`.

The suite must stay green and existing tests must not be deleted or weakened.
If a change intentionally changes behaviour, update the test and explain why in
the pull request.

## Engineering rules

- **Stay read-only.** PHANTOM must never modify, delete, or rewrite scanned
  source files. The only permitted writes are user-requested report files.
- **Never execute scanned code.** No `eval`, `new Function`, `vm`, or dynamic
  import of scanned files.
- **Be conservative.** Findings are signals. Keep confidence levels and
  limitation text honest; do not claim runtime proof.
- **Redact before truncating.** Report excerpts pass through
  `src/core/redact.ts`. New excerpt fields must be redacted too.
- **Avoid new runtime dependencies** unless they are clearly necessary. Explain
  the security and maintenance impact in the pull request.
- **Keep the public JSON contract stable.** `schemaVersion` changes require an
  explicit migration note.
- **Use ESM and NodeNext imports.** Relative imports end in `.js`.
- **No telemetry or network calls** from the analyzer.

## Style

There is no formatter or linter configured yet. Match the surrounding code:
two-space indentation, single quotes, semicolons, explicit return types on
exported functions, and descriptive names. Keep comments about *why*, not
*what*. `npm run typecheck` enforces strictness.

## Pull requests

- Keep each pull request focused.
- Include a short description, the problem, and the approach.
- List the commands you actually ran and their results.
- Add tests for new behaviour and for bug fixes.
- Update `README.md` and `CHANGELOG.md` when user-visible behaviour changes.
- Do not commit generated `dist/`, `*.tgz`, or report files.
- Do not publish to npm or push tags from a pull request.

## Reporting bugs

Use the bug report issue template. Include:

- PHANTOM version and Node version.
- The command you ran.
- A minimal reproduction or a link to a fixture.
- Expected versus actual output, with secrets removed.

## License

By contributing, you agree that your contributions are licensed under the MIT
License in [LICENSE](LICENSE).
