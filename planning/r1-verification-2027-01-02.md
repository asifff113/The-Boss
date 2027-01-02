# R1 verification · 2 January 2027

[Checkpoint](r1-checkpoint.md) · [Merge rules](merge.md) · [Claude’s R2 ledger](r2-checkpoint.md)

## After the merge of #51

Verified [main CI](https://github.com/asifff113/The-Boss/actions/runs/53255676870) and the tree against the approved revision. All four jobs passed. New checks used isolated archives on Windows with Node 24.22.3, a validated lockfile, npm ci --ignore-scripts, synthetic inputs, no native add-ons and no live services.

## Windows rights fixture

**R1 pass for the code** · [#52](https://github.com/asifff113/The-Boss/pull/52) · `fix/windows-rights-test-ids` · `3d552fa1bd7f7967cad3ba21065eac4896a76787` on `3c1b77dd66e9a5ff08fd7cd93c6068a0d58f2dba`. Claude authored this change. R1 reviewed it independently.

Only [mock owner IDs and the closed-process comparison](https://github.com/asifff113/The-Boss/blob/3d552fa1bd7f7967cad3ba21065eac4896a76787/test/windows-rights.test.js#L9-L61) changed. All seven test bodies are byte-identical to main. The four new IDs fit the unsigned 32-bit buffer. No driver, permission, assertion or workflow changes.

In a fresh Node process for each case, override `process.pid` with Object.defineProperty before loading `test/windows-rights.test.js`. Windows libraries are mocked. Results are passes out of seven.

| Simulated PID | Main | #52 |
| --- | --- | --- |
| 502, 504 | 4 each | 7 each |
| 503 | 6 | 7 |
| 500, 501, 508, 65536, 1000000 | 7 each | 7 each |

The unmodified PID also passed 7/7 on #52. As a negative control, omit just [the higher-rights rejection](https://github.com/asifff113/The-Boss/blob/3c1b77dd66e9a5ff08fd7cd93c6068a0d58f2dba/app/native.js#L195-L206) in memory. At 502 and 504, #52 again failed foreground blocking, pointer blocking and typing after key release. These match [#18’s first Windows failure](https://github.com/asifff113/The-Boss/actions/runs/53258355892/job/164931475787). Its real PID was unreported, so the historical cause remains unproven.

[Windows](https://github.com/asifff113/The-Boss/actions/runs/53260792593/job/164939121999), [macOS](https://github.com/asifff113/The-Boss/actions/runs/53260792593/job/164939122259) and [Ubuntu](https://github.com/asifff113/The-Boss/actions/runs/53260792593/job/164939122354) passed npm run check. [Two screens](https://github.com/asifff113/The-Boss/actions/runs/53260792593/job/164939122292) passed. GitHub cancelled the old Windows and Ubuntu jobs when the base moved. macOS passed. The [replacement merge tree](https://github.com/asifff113/The-Boss/commit/88352a866a63188db36e5bdaa38a1bc2e0af462d) has parents `0a31eb26` and `3d552fa1`. Only the six #18 research fixture files changed on main. [Current-base checks](https://github.com/asifff113/The-Boss/actions/runs/53262551270) are pending. Claude owns the final checks and merge. No real elevated apps tested locally.

## Voice replay scoring

**Changes needed** · [#24](https://github.com/asifff113/The-Boss/pull/24) · `test/tb-04-voice-replay-matrix` · `012400d114da5488d01b64331989763c39b2aff8` · P owns fixes. Source forked from `a60ed529bd83658ae7c4b745998601900c0e7c8b`. [Ubuntu checkout](https://github.com/asifff113/The-Boss/actions/runs/53255796435/job/164923265632) logged merge `531314b` into `3c1b77dd`. [Desktop jobs passed](https://github.com/asifff113/The-Boss/actions/runs/53255796435) but [two screens was cancelled](https://github.com/asifff113/The-Boss/actions/runs/53255796435/job/164923265810).

29/29 tests passed. I reversed the results and independently checked 14 scenarios spanning 990,000 synthetic ms. C held two tasks with no errors. D had two false activations, three misses, one unnecessary question, two drops and one held task. Action latency median/p95 was 360/620 ms for C and 290/400 ms for D.

1. [Wake scoring](https://github.com/asifff113/The-Boss/blob/012400d114da5488d01b64331989763c39b2aff8/test/fixtures/voice-replay-04/wake-score.js#L90-L162) reports 14 decisions with 13 rows after removing w01 from C. Removing the results property reports 14 decisions with zero rows. Errors are listed, yet the published rates look valid. Explicitly dropping w01 correctly yields 13 decisions. Suppress invalid summaries or count validated decisions separately.
2. [Clip c10](https://github.com/asifff113/The-Boss/blob/012400d114da5488d01b64331989763c39b2aff8/test/fixtures/voice-replay-04/clips.js#L116-L124) requires clarification. Score only c10 with verdict reject. [The scorer](https://github.com/asifff113/The-Boss/blob/012400d114da5488d01b64331989763c39b2aff8/test/fixtures/voice-replay-04/score.js#L92-L109) awards correct-reject. Track missed clarification separately.
3. For one action, [clip validation](https://github.com/asifff113/The-Boss/blob/012400d114da5488d01b64331989763c39b2aff8/test/fixtures/voice-replay-04/score.js#L25-L36) accepts latency -1, NaN and Infinity. Wake validation flags -1 but still reports median and p95 of -1. Exclude invalid samples in both.

Synthetic transcript scoring only. The [TB-04](04.md) two-engine audio comparison remains unverified.

## Earlier reviews against 30771ef2

Reviewed each submitted revision against its own base. Main was `30771ef2f21d28e58d5e7457e6113aa3baf1e702`. For PRs based on `a60ed529bd83658ae7c4b745998601900c0e7c8b`, the difference to main is README only. [Main CI](https://github.com/asifff113/The-Boss/actions/runs/53218206337) failed Ubuntu and macOS on three Windows command cases and zoom Copy. Its two-screen job also failed. Windows passed. I checked the Ubuntu failures on #14, #15, #20, #22, #27, #38, #43 and #50. Each had those same four failing tests. The separate Windows failures below were absent on main. Each result below applies only to the stated revision. Tests used disposable archives, Node 24.22.3 on Windows, fake drivers and synthetic data. No personal desktop input, microphone, real provider or application changes.

## TB-01

**Pass** · [#51](https://github.com/asifff113/The-Boss/pull/51) · `fix/tb-01-shared-ci` · `b967a5695d89d7d8a831a84134539dfe03b10985` on main. [R1 code pass](TB-01-review-handoff.md) still applies. Verified attempt 1 on the exact SHA. [Ubuntu](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908594031), [macOS](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908594078), [Windows](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908594328) and [two screens](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908593738) all finished successfully. Attempt 2 also passed on this SHA across [Ubuntu](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164914650074), [macOS](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164914650147), [Windows](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164914650080) and [two screens](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164914649934). The hosted requirement is met. The [earlier synthetic stale Done caveat](TB-01-review-handoff.md) remains a follow-up. No runner reproduced it. GitHub shows [#51 merged at 3c1b77dd](https://github.com/asifff113/The-Boss/commit/3c1b77dd66e9a5ff08fd7cd93c6068a0d58f2dba). Claude owns the [post-merge main check](https://github.com/asifff113/The-Boss/actions/runs/53255676870), in progress at handoff.

## TB-02

**Changes needed** · [#20](https://github.com/asifff113/The-Boss/pull/20) · `fix/tb-02-workflow-preview` · `f173557b62ad0db7c239429d516e6b78b1f841f7` based on `a60ed529`. [Hosted run](https://github.com/asifff113/The-Boss/actions/runs/53252725077) failed Ubuntu and macOS. Keep #20 as the candidate over #13.

88/88 supplied bar and preview tests passed with fixture fsync stubbed. App-only identity now fails and open-then-type defers correctly. Stop, dismissal, edited template, supersession, changed handle and stable approval controls passed.

**Two identity gaps remain.** With the [advance harness](https://github.com/asifff113/The-Boss/blob/f173557b62ad0db7c239429d516e6b78b1f841f7/test/workflow-preview.test.js#L1200-L1231), save and preview `go ["click Next"]`. Set either hook before Run, one per fresh fixture.

```js
h.setBeginInputHook(() => h.setWindow("hwnd-1", "other-window"));

h.setBeginInputHook(() => h.setSnapshotHook(async () => {
  h.setSnapshotHook(null);
  h.setWindow("hwnd-2", "other-window");
}));
```

Both produced one approval request, one simulated click and page 2. Expected zero approvals and clicks. [The handoff](https://github.com/asifff113/The-Boss/blob/f173557b62ad0db7c239429d516e6b78b1f841f7/app/main.js#L6611-L6635) lacks a live accessibility window. [The matcher](https://github.com/asifff113/The-Boss/blob/f173557b62ad0db7c239429d516e6b78b1f841f7/app/workflow-preview.js#L52-L83) tolerates its absence. B should bind the first actual replay observation to the preview and recheck focus after the read.

**The new notice wait cannot succeed.** The [renderer fixture](https://github.com/asifff113/The-Boss/blob/f173557b62ad0db7c239429d516e6b78b1f841f7/app/bar.js#L304-L343) returned mode `idle`, sheet kind `notice`, hidden false on a preview end. [Step 13](https://github.com/asifff113/The-Boss/blob/f173557b62ad0db7c239429d516e6b78b1f841f7/scripts/check-continuous-voice.js#L599-L607) waits for mode `notice`. Wait for the visible preview sheet before Escape. [Hosted Windows](https://github.com/asifff113/The-Boss/actions/runs/53252725077/job/164913557648) timed out waiting for this notice. No local Electron run.

## TB-03

**Changes needed** · [#14](https://github.com/asifff113/The-Boss/pull/14) `fix/hey-tv-wake-alias` at `1c950442ff598c2f7598f284b0857e67687ad27c` on `a60ed529`, and [#15](https://github.com/asifff113/The-Boss/pull/15) `fix/tb-03-wake-followup` at `15edcc78de09dfc755b782642de86dcc18c1aeb5`. The child descends from `1d08dd46431b2e653f8ea465023aca2f85d33eed` and carries the same Chrome assertion change. [Parent CI](https://github.com/asifff113/The-Boss/actions/runs/53252848783) and [child CI](https://github.com/asifff113/The-Boss/actions/runs/53252848359) lack full passes. [Parent Windows](https://github.com/asifff113/The-Boss/actions/runs/53252848783/job/164913893999) and [child Windows](https://github.com/asifff113/The-Boss/actions/runs/53252848359/job/164913897883) both saw ai instead of launch. The stacked two-screen check was skipped.

Gate, wake, session and bar tests passed 95/95 and 97/97 respectively, plus the child’s listener test. Both wake spellings work with the setting off in Keep listening. Suffix filler and noise now produce zero requests. The inline suffix, manual dictation and Stop controls pass.

**Armed fallback.** In [the listener harness](https://github.com/asifff113/The-Boss/blob/15edcc78de09dfc755b782642de86dcc18c1aeb5/test/typed-command.test.js#L2332-L2355), use now 1000, armedUntil 21000, wakeEnabled false and wakeFree true. On fresh openings, “Hey TV show was great last night”, “Hey TVGuide” and “I said Hey TV open Chrome” each submitted the entire sentence once. The [explicit branch](https://github.com/asifff113/The-Boss/blob/15edcc78de09dfc755b782642de86dcc18c1aeb5/app/voice-gate.js#L435-L459) accepts rejected prefixes and reported speech. B should reject these while retaining “write an email that says hey TV fans welcome”.

I also reproduced [R2’s missed commands](TB-03-review-handoff.md) on the parent gate and child listener. “Write that he told me to wait”, “email Priya that they asked for the invoice” and “Hey TB, type 'hello world'” all failed. The unquoted typing control passed.

**Chrome fixture.** [The new assertion](https://github.com/asifff113/The-Boss/blob/15edcc78de09dfc755b782642de86dcc18c1aeb5/scripts/check-continuous-voice.js#L639-L644) expects launch with “Chrome”. All three parsers returned lowercase `chrome`. [Only Linux uses driver.launch](https://github.com/asifff113/The-Boss/blob/15edcc78de09dfc755b782642de86dcc18c1aeb5/app/main.js#L3954-L3982). macOS logs open and the Windows mock misses Chrome. B should stub all platform launch paths and check one fresh event per command.


## TB-09

**Changes needed** · [#22](https://github.com/asifff113/The-Boss/pull/22) · `feat/tb-09-directed-speech-eval` · `1e0e89ccab9c08bdb6e57e83c74079dae95051fa` on `a60ed529`. [Hosted checks](https://github.com/asifff113/The-Boss/actions/runs/53252725241) passed Windows and failed Ubuntu, macOS and two screens. Offline only.

6/6 in-process tests passed. I ran the evaluator CLI separately with JSON output, excluding the subprocess test. Development and held-out splits contain 70 and 38 synthetic examples over two and one assumed hours. Baseline false actions were 21 and 16. The candidate reported zero false actions, misses or excess confirmations on both.

Use the active and idle `heldout-wake-window-polite` states from `buildHeldOutCorpus()`, swap only the transcript and call `classifyDirectedSpeech` with the wake hook. Emailing Priya and comparing files now pass. “Can you bring me the charger” and “Could you take the dog out” ask for confirmation.

**Same intent, different response.** Both states accepted “Bring me the charger”, “Please take the dog out” and “Turn the oven off” outright. Both rejected “Have you saved my file” as side talk. [Wake-window routing](https://github.com/asifff113/The-Boss/blob/1e0e89ccab9c08bdb6e57e83c74079dae95051fa/app/voice-classifier.js#L404-L441) gates errands on a modal question and drops task questions too broadly. B should test paraphrases, ask on ambiguous errands and preserve digital task questions. No real audio performance claim.

## TB-13

**Changes needed** · [#50](https://github.com/asifff113/The-Boss/pull/50) · `feat/tb-13-text-desktop` · `47de63abc90b02ec86414c92a22ddcb0460c760a` on `30771ef2`. [Hosted checks](https://github.com/asifff113/The-Boss/actions/runs/53252160353) passed Windows and failed Ubuntu, macOS and two screens. 12/12 planner tests passed, including asynchronous focus changes, group swaps and missing image capabilities. Stable text and crop controls dispatched once each. Null foreground blocked dispatch.

1. In the [duplicate fixture](https://github.com/asifff113/The-Boss/blob/47de63abc90b02ec86414c92a22ddcb0460c760a/test/text-desktop.test.js#L932-L978), keep the second Alpha Save button in the post-approval snapshot. Return only `{window, control}` from inspect. One click dispatches. Returning both controls prevents it. [Inspection](https://github.com/asifff113/The-Boss/blob/47de63abc90b02ec86414c92a22ddcb0460c760a/app/text-desktop.js#L504-L563) skips uniqueness without the list. B should fetch current peers or require evidence of a unique match.
2. With tested image input, approved vision and review all, remove the single unlabeled gear from the live controls while the text planner returns its crop. Keep the same foreground window. One snapshot, one mock capture and one click resulted. Removing the gear during approval also produced a click. [Crop validation](https://github.com/asifff113/The-Boss/blob/47de63abc90b02ec86414c92a22ddcb0460c760a/app/text-desktop.js#L1045-L1071) uses the original observation. [Dispatch](https://github.com/asifff113/The-Boss/blob/47de63abc90b02ec86414c92a22ddcb0460c760a/app/text-desktop.js#L1218-L1243) checks the window alone. B should re-resolve the target before capture and after approval. No live capture, native input or cost measurement.

## TB-15

**Changes needed** · [#43](https://github.com/asifff113/The-Boss/pull/43) · `feat/tb-15-outcome-verification` · `2cfe3b108c86da64215f7bd1943ce60939e78dd4` on `a60ed529`. [Hosted checks](https://github.com/asifff113/The-Boss/actions/runs/53251904039) passed Windows and failed Ubuntu, macOS and two screens.

23/23 tests passed. Two immediate polls with file reads a/ab/abc and a/b/c stayed uncertain. a/ab/ab verified. Aborting inside each of readDraft, listRecords and readFile returned uncertain/cancelled with automatic retry disabled.

**Old records can still verify.** With no key, use `expectedPayload: "A"`, a zero delay, and `listRecords` returning one row with matching payload. I independently reproduced [R2’s cases](TB-15-review-handoff.md). Prior IDs `["1"]` with numeric ID 1, `[1]` with string ID "1" and `[undefined]` with ID 1 all returned verified/record_found. Same-type prior ID stayed uncertain. A different ID verified.

[Baseline validation](https://github.com/asifff113/The-Boss/blob/2cfe3b108c86da64215f7bd1943ce60939e78dd4/app/outcome-verify.js#L594-L606) accepts invalid entries and [membership](https://github.com/asifff113/The-Boss/blob/2cfe3b108c86da64215f7bd1943ce60939e78dd4/app/outcome-verify.js#L733-L741) compares types. A should validate every prior ID and compare a consistent representation or refuse ambiguous types. No live submission.

## TB-37C

**Changes needed** · [#38](https://github.com/asifff113/The-Boss/pull/38) · `feat/tb-37c-research-plan-parser` · `ea9ced10ee1ae25fe112927d4b582c06447cd560` on `a60ed529`. [Hosted checks](https://github.com/asifff113/The-Boss/actions/runs/53252326725) passed Windows and failed Ubuntu, macOS and two screens.

9/9 tests passed. All eight prompts matched #18 at `4cdde232` from pages and synthetic PDF. Missing and partial bindings retained eight and six blockers through review and edit. Both denied approval. Actual #23 v2 at `11140bcd` accepted the seven remaining rows after a skip and two successive corrections after normal creation.

1. Under “1. Common prompt” put “Do the following”, “1. Compare prices.”, “2. Output the full breakdown.” and “Never contact real people.” on separate lines, then a valid Qwen destinations table. The last two instructions disappeared without blockers and approval succeeded. “2. Compare the requirements for option B.” also truncated. “2. List risks.” preserved everything. [Heading detection](https://github.com/asifff113/The-Boss/blob/ea9ced10ee1ae25fe112927d4b582c06447cd560/app/research-plan.js#L85-L137) matches words within instructions. B should preserve them or block ambiguous parsing.
2. **Initial revision mismatch.** Approve the eight rows, edit row-1, reapprove, then [create state from that review](https://github.com/asifff113/The-Boss/blob/ea9ced10ee1ae25fe112927d4b582c06447cd560/app/research-plan.js#L1794-L1809). Creation passed. Edit row-1 again, approve and apply the [revision events](https://github.com/asifff113/The-Boss/blob/ea9ced10ee1ae25fe112927d4b582c06447cd560/app/research-plan.js#L1889-L1903). The event targets revision 2 while v2 initialized revision 1. Actual applyAll returned unknown_revision. B should align the initial revision with the state contract and test with that module. Prototype screens untested.
3. A [three-column table](https://github.com/asifff113/The-Boss/blob/ea9ced10ee1ae25fe112927d4b582c06447cd560/app/research-plan.js#L212-L270) with Qwen followed by `| 2 | Claude |` silently lost Claude. Approval succeeded with one row. Adding the Chat cell restored both. Require clarification for incomplete rows.

## TB-37D

**Changes needed** · [#27](https://github.com/asifff113/The-Boss/pull/27) · `test/tb-37d-docx-export` · `b1e449682070ceb51c9c45d88d838259e507f794` on `a60ed529`. [Hosted checks](https://github.com/asifff113/The-Boss/actions/runs/53253594240) failed Ubuntu, macOS and two screens. Windows was still packaging at the last check.

48/48 tests passed. U+000B was removed and reported. .NET ZIP and XML readers accepted the parts in four output documents. Mismatched revision failed, and the new collision name matched the saved report. Word and live services untested.

1. **An existing partial file is lost.** In a new temporary folder, put sample text in `reportFileName(row) + ".partial"` before exporting. [The writer](https://github.com/asifff113/The-Boss/blob/b1e449682070ceb51c9c45d88d838259e507f794/app/research-export.js#L203-L216) reused and renamed that file. P should create a unique temporary file exclusively and clean up only an owned file.
2. **Retry changes unrelated entries.** Export one collected answer, one skipped row and one planned row without an answer. Retry the first with changed content. [Manifest rebuilding](https://github.com/asifff113/The-Boss/blob/b1e449682070ceb51c9c45d88d838259e507f794/app/research-export.js#L539-L572) changed skipped and no-answer export states to failed. Calling retry directly with the skipped row and matching answer wrote a report. P should preserve intentional absences and honor skips.
3. **Retry reports success on index failure.** After that collision, retry the original answer and throw from the rename to Index.docx. [The error result](https://github.com/asifff113/The-Boss/blob/b1e449682070ceb51c9c45d88d838259e507f794/app/research-export.js#L578-L595) included indexError and ok true. The manifest still named the second file while retry returned the first. Return ok false with the saved evidence.

## TB-07

**Offline pass, changes needed for malformed input** · [#49](https://github.com/asifff113/The-Boss/pull/49) · `puku/tb-07-span-pairing-validation` · `080172db1a102998081c36b79c6d54d8824ea144` on #25 `2544e954e6bc9b4c62ed493934ec1c8b17f855f5`. Carry forward the offline pass for well-formed fixtures only. [Hosted checks](https://github.com/asifff113/The-Boss/actions/runs/53225584836) passed Windows, failed Ubuntu and macOS and skipped two screens. Earlier runs passed 12/12 parent and 26/26 child tests. No repeated suite or live timing claim.

[Earlier additional probes](https://github.com/asifff113/The-Boss/pull/49#issuecomment-8295132320) need P’s attention before trusting malformed input. Empty data with minimumPairs set to -1 or "oops" returned complete. A measured warm model row with skipped set to the string "screenMs" also passed, while the array equivalent failed. Require [a positive integer threshold](https://github.com/asifff113/The-Boss/blob/080172db1a102998081c36b79c6d54d8824ea144/scripts/request-span-summary.js#L219-L221) and [validate the optional list shape](https://github.com/asifff113/The-Boss/blob/080172db1a102998081c36b79c6d54d8824ea144/scripts/request-span-summary.js#L52-L76).
