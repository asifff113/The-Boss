# Puku AI checkpoint · Role P

[Worker page](workers/puku-ai.md) · [Assignments](README.md) · [Merge rules](merge.md)

## Current task

**TB-37D — research report files.** The eight findings in [TB-37D-review-handoff.md](TB-37D-review-handoff.md) are fixed on [PR #27](https://github.com/asifff113/The-Boss/pull/27), which stays in draft until R1 and R2 have reviewed the new head.

## Completed work

- Base `a60ed529bd83658ae7c4b7455998601900c0e7c8b`, branch `test/tb-37d-docx-export`, head `b1e449682070ceb51c9c45d88d838259e507f794`. No force-push; the reviewed commit `0c8a622b` is still the parent.
- All eight findings fixed, each with a regression test written first:
  1. XML 1.0 forbidden characters are removed and reported; `readDocx` refuses a corrupt package; the tests also read every package with independent ZIP and XML readers.
  2. A row's research status is never changed by an export; the export outcome is recorded separately as `exportStatus`.
  3. `rowId` and `revision` are checked before anything is written; empty answer blocks and a malformed saved `result` are refused.
  4. `retryExport` rebuilds the index and manifest from the reports on disk; an unchanged repeated export is idempotent.
  5. The `.partial` file the call owns is removed after a failed write or rename; nothing else in the directory is touched.
  6. A failed index or manifest returns `{ ok: false, entries, indexError, reportsWritten }`.
  7. Only `http`, `https` and this export's own report names are written as links; anything else becomes plain text with a recorded reason.
  8. `fileName` is derived from the path that was actually written, and the index and manifest agree with it.
- PR #27 description updated with the corrected head, the red/green evidence and the independent verification list. The PR is still a draft.
- Files changed: `app/research-docx.js`, `app/research-export.js`, `test/research-export.test.js`, `docs/research-export.md`. No shared interface and no dependency was touched; `package.json` and `package-lock.json` are unchanged.

## Tests

Node 24.19.0 on Windows, synthetic answers, directories from `mkdtempSync`.

- `node --test test/research-export.test.js` at `b1e44968`: **48 passed, 0 failed**.
- Same file at the reviewed `0c8a622b`: **15 passed, 33 failed** (red evidence).
- Full `node --test` at `b1e44968`: 1350 tests, 1098 passed, 240 failed, 12 skipped.
- Full `node --test` at `0c8a622b`: 1317 tests, 1065 passed, 240 failed, 12 skipped.
- The 240 failures are identical before and after; the only delta is the 33 new passing tests.
- `prettier --check` on the four changed files: exit 0.

## GitHub Actions

- [Run 53253594240](https://github.com/asifff113/The-Boss/actions/runs/53253594240) started on `b1e44968`. Windows, macOS, Ubuntu and the two-screen job were still running when this checkpoint was written; no result is claimed yet.
- Main already fails the macOS, Ubuntu and two-screen jobs at `a60ed529`, so compare the new run against [main's run 53218206337](https://github.com/asifff113/The-Boss/actions/runs/53218206337).

## Remaining issues and limitations

- No Word application was opened; validation is the independent ZIP and XML readers plus reopen-and-compare.
- TB-37B is still an open draft, so this branch does not import `app/research-state.js`. The modules read the 37B row shape and never write research state; wiring is for the integration stage.
- Relative links are limited to report names of the current export, which is stricter than "any relative link".

## Dependencies and blockers

- R1 and R2 must review `b1e44968` before the PR leaves draft.
- Shared CI is blocked on #51, so no new feature PR is opened from this checkpoint.

## Next smallest step

Wait for run 53253594240 to finish, record its result here, then start [TB-37A](37-stages.md) verification on [PR #18](https://github.com/asifff113/The-Boss/pull/18) at `4cdde232cfae34f5ab022aef837384e26c2569f1` without changing it unless its evidence is stale.

## What R1 and R2 must independently verify

- A generated document containing U+000B and U+0000, read by an independent strict XML reader and an independent ZIP reader.
- A row at revision 2 with an answer marked revision 1, and an empty `blocks` array: both refused with nothing written.
- A row at `planned`, `uncertain`, `collected`, `blocked` or `skipped` keeps its status after a successful export.
- A failed rename and an interrupted write leave no `.partial` file and no damage to an existing document.
- A failed index write returns the exported entries; a rerun rebuilds the index without a duplicate report.
- Collision: a retry with updated content returns the suffixed name, and that file holds the new answer while the original is intact.
- `javascript:`, `file://server/share`, network paths, traversal and `data:` targets, and a relative name of this export's own reports.
