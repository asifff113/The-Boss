# Puku AI checkpoint · Role P

[Worker page](workers/puku-ai.md) · [Assignments](README.md) · [Merge rules](merge.md)

## Current task

Four assignments worked this session: **TB-37D** (all eight review findings fixed, awaiting R1 and R2), **TB-37A** (verified, nothing changed), **TB-07** (parent and child verified, nothing changed) and **TB-04** (wake, session and background scenarios added). The next item in the Role P queue is [TB-12](12.md) on [PR #28](https://github.com/asifff113/The-Boss/pull/28).

## TB-37D · research report files · PR #27

- Base `a60ed529bd83658ae7c4b7455998601900c0e7c8b`, branch `test/tb-37d-docx-export`, head `b1e449682070ceb51c9c45d88d838259e507f794`. No force-push; the reviewed commit `0c8a622b` is still the parent.
- All eight findings in [TB-37D-review-handoff.md](TB-37D-review-handoff.md) are fixed, each with a regression test written first:
  1. XML 1.0 forbidden characters are removed and reported; `readDocx` refuses a corrupt package; the tests also read every package with independent ZIP and XML readers.
  2. A row's research status is never changed by an export; the export outcome is recorded separately as `exportStatus`.
  3. `rowId` and `revision` are checked before anything is written; empty answer blocks and a malformed saved `result` are refused.
  4. `retryExport` rebuilds the index and manifest from the reports on disk; an unchanged repeated export is idempotent.
  5. The `.partial` file the call owns is removed after a failed write or rename; nothing else in the directory is touched.
  6. A failed index or manifest returns `{ ok: false, entries, indexError, reportsWritten }`.
  7. Only `http`, `https` and this export's own report names are written as links; anything else becomes plain text with a recorded reason.
  8. `fileName` is derived from the path that was actually written, and the index and manifest agree with it.
- PR #27 description updated. The PR is still a draft.
- Files changed: `app/research-docx.js`, `app/research-export.js`, `test/research-export.test.js`, `docs/research-export.md`. No shared interface and no dependency was touched.
- Tests on Node 24.19.0, Windows:
  - `node --test test/research-export.test.js` at `b1e44968`: **48 passed, 0 failed**.
  - Same file at the reviewed `0c8a622b`: **15 passed, 33 failed** (red evidence).
  - Full `node --test` at `b1e44968`: 1350 tests, 1098 passed, 240 failed, 12 skipped. At `0c8a622b`: 1317 tests, 1065 passed, 240 failed, 12 skipped. The failure count is identical before and after; the only delta is the 33 new passing tests.
  - `prettier --check` on the four changed files: exit 0.
- [Run 53253594240](https://github.com/asifff113/The-Boss/actions/runs/53253594240) on `b1e44968`: macOS, Ubuntu and the two-screen job have failed; Windows was still running when this checkpoint was written, so no Windows result is claimed. Main already fails the same three jobs at `a60ed529` ([run 53218206337](https://github.com/asifff113/The-Boss/actions/runs/53218206337)); the failure logs were not readable while the run was in progress, so the comparison is still open.
- Limitations: no Word application was opened; TB-37B is still a draft, so this branch does not import `app/research-state.js`; relative links are limited to report names of the current export.

## TB-37A · research fixtures · PR #18

- Head `4cdde232cfae34f5ab022aef837384e26c2569f1`, unchanged. `node --test test/research-37a-fixture.test.js`: **29 passed, 0 failed**.
- A disposable probe re-derived every acceptance item from the fixture: eight original submissions and seven after the correction with seven distinct answer files and the first four entries byte-identical; stale rejection at ledger, row and plan-revision level; wrong destination and unknown row; missing, duplicate and malformed records; missing skip record, duplicate skip record and a send for a skipped row; outdated and duplicate answer filenames; and the row shape against the TB-37B state vocabulary.
- Cross-checked against TB-37B at `11140bcdeda2a18485c05773546f81265bfcde3e` in a read-only worktree that was removed afterwards: `create` accepts all eight fixture rows, every row can be driven to `verified` and `recover` reports all eight as finished, a `revise` on a verified row is accepted, a late `collect` is refused as `result_conflict`, and re-approving a finished row is refused as `not_allowed`.
- Evidence posted as a [comment on #18](https://github.com/asifff113/The-Boss/pull/18#issuecomment-8299949519). R2's passing verdict at this SHA still holds.

## TB-07 · request timing · PR #25 and PR #49

- Parent `2544e954e6bc9b4c62ed493934ec1c8b17f855f5` on `main`, child `080172db1a102998081c36b79c6d54d8824ea144` on the parent. Neither was changed.
- `node --test test/request-span-summary.test.js` at the child head: **26 passed, 0 failed**.
- A disposable probe recomputed pairing, duplicates, missing measurements, malformed flags, median and p95, failure and wrong-action counts and the privacy shape from the raw rows rather than from the module's buckets. All matched. The summary imports no clock and no network client, so every number is synthetic and **no application speed is claimed**.
- The parent alone reports no `pairing` block and computes coverage from `min(cold.samples, warm.samples)`, so a repeated pair passes the 30-pair requirement there. #49 must land after #25, and #25 alone does not satisfy the paired-run acceptance criterion.
- Evidence posted as a [comment on #49](https://github.com/asifff113/The-Boss/pull/49#issuecomment-8299980414). R1's "pass for offline summarization only" verdict still holds.

## TB-04 · voice evaluation · PR #24

- Base `a60ed529`, branch `test/tb-04-voice-replay-matrix`, head `012400d114da5488d01b64331989763c39b2aff8`, pushed.
- Added `test/fixtures/voice-replay-04/wake-scenarios.js`, `wake-results.js`, `wake-score.js` and `test/tb-04-wake-scenarios.test.js`; updated the fixture README. No file under `app/` and no Antigravity 2 branch was touched, and the existing twelve-clip matrix is unchanged.
- Coverage: Hey TB and Hey TV, a wake phrase over fan noise at a distance, filler, noise only, television containing a wake phrase, media playback, a repeated wake phrase, background conversation while a task runs from both speakers, genuine follow-ups in English and Bangla, a ten-minute idle period and a command after it.
- False activations, missed commands, unnecessary questions, held tasks, dropped scenarios and latency stay separate; every decided scenario lands in exactly one exclusive bucket and the overlap counter is never part of that total.
- `node --test test/tb-04-voice-replay.test.js test/tb-04-wake-scenarios.test.js`: **29 passed, 0 failed**. `prettier --check` on the new files: exit 0.
- The real-engine half of the acceptance test is still not implemented; it needs an approved run on a disposable GitHub-hosted Windows runner with real audio.

## Dependencies and blockers

- R1 and R2 must review `b1e44968` (PR #27) and `012400d1` (PR #24) before either leaves its current state.
- Shared CI is blocked on #51, so no new feature PR is opened from this checkpoint.
- Run 53253594240 has not finished, so the Windows result for PR #27 is unrecorded.

## Next smallest step

Read the [TB-12 brief](12.md) and [PR #28](https://github.com/asifff113/The-Boss/pull/28), compare the implementation against its acceptance criteria and add regression tests for what is missing. In parallel, record the finished result of run 53253594240 here.

## What R1 and R2 must independently verify

**PR #27, `b1e44968`:**

- A generated document containing U+000B and U+0000, read by an independent strict XML reader and an independent ZIP reader.
- A row at revision 2 with an answer marked revision 1, and an empty `blocks` array: both refused with nothing written.
- A row at `planned`, `uncertain`, `collected`, `blocked` or `skipped` keeps its status after a successful export.
- A failed rename and an interrupted write leave no `.partial` file and no damage to an existing document.
- A failed index write returns the exported entries; a rerun rebuilds the index without a duplicate report.
- Collision: a retry with updated content returns the suffixed name, and that file holds the new answer while the original is intact.
- `javascript:`, `file://server/share`, network paths, traversal and `data:` targets, and a relative name of this export's own reports.

**PR #24, `012400d1`:**

- That a false activation and a missed command never share a scenario, and that a held task raises neither counter.
- That a dropped scenario stays in the audio denominator and is never a pass.
- That the existing twelve-clip expectations are unchanged.
