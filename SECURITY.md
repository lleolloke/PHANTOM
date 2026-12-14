# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |
| < 0.1 | No |

## Reporting a vulnerability

Do not open a public issue for a security problem.

Use **Security → Advisories → Report a vulnerability** in the
[PHANTOM repository](https://github.com/lleolloke/PHANTOM/security/advisories/new).
If private reporting is not yet enabled, contact a repository maintainer through
a private channel and include:

- A description of the issue and its impact.
- The PHANTOM and Node.js versions.
- A minimal reproduction, command, or fixture.
- Whether the issue affects scanned files, report contents, or the CLI.

Please allow reasonable time for triage before public disclosure. This is a
volunteer project; response times are best effort.

## Scope

PHANTOM is a static analyzer. Relevant security topics include:

- **Scanned-file safety.** PHANTOM must never modify or delete scanned files and
  must never execute scanned code.
- **Report contents.** Reports include short source excerpts. Recognized
  credentials are redacted, but redaction is pattern-based and cannot be
  complete. Treat reports as sensitive until reviewed.
- **Path handling.** Scans must not escape the requested project root or follow
  symbolic links.
- **Dependency vulnerabilities.** Production dependency advisories are tracked
  with `npm audit` and addressed as patched releases become available.
- **CLI input.** Malformed globs, paths, and arguments must produce a clear error
  and exit code 2, not a crash.

## Out of scope

- Findings that turn out to be false positives or false negatives. These are
  correctness bugs; use the bug report template.
- Vulnerabilities in the project being scanned.
- Reports that a user chooses to publish without reviewing them.

## Dependency advisories

Run `npm audit` and `npm audit --omit=dev` before a release. Because PHANTOM
ships a CLI and a small library, both production and development advisories are
reviewed, but production advisories block a release.
