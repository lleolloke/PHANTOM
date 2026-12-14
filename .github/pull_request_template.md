## Summary

<!-- What does this pull request change, and why? -->

## Related issue

<!-- Link the issue, or write "none". -->

## Type of change

- [ ] Bug fix
- [ ] New detection rule
- [ ] CLI or report behavior
- [ ] Documentation
- [ ] Packaging, CI, or tooling
- [ ] Refactor with no behavior change

## Checklist

- [ ] I ran `npm run check` and it passed.
- [ ] I added or updated tests for the change.
- [ ] Existing tests were not deleted or weakened.
- [ ] New report excerpt fields are passed through `src/core/redact.ts`.
- [ ] PHANTOM still never modifies or executes scanned source code.
- [ ] I updated `README.md` and `CHANGELOG.md` for user-visible changes.
- [ ] I did not commit `dist/`, `*.tgz`, or report files.
- [ ] I did not publish to npm, push tags, or commit on someone else's behalf.

## Verification

<!-- List the commands you actually ran and their results. -->

```text
npm run check
npm run test:package
```

## Notes for reviewers

<!-- Known limitations, follow-ups, or decisions that need discussion. -->
