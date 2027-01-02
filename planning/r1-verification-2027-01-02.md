# R1 verification · 2 January 2027

[Checkpoint](r1-checkpoint.md) · [Merge rules](merge.md) · [Claude’s R2 ledger](r2-checkpoint.md)

Reviewed each submitted revision against its own base. Main was `30771ef2f21d28e58d5e7457e6113aa3baf1e702`. For PRs based on `a60ed529bd83658ae7c4b745998601900c0e7c8b`, the difference to main is README only. [Main CI](https://github.com/asifff113/The-Boss/actions/runs/53218206337) failed Ubuntu and macOS on three Windows command cases and zoom Copy. Its two-screen job also failed. Windows passed. Each result below applies only to the stated revision. Tests used disposable archives, Node 24.22.3 on Windows, fake drivers and synthetic data. No personal desktop input, microphone, real provider or application changes.

## TB-01 · Insufficient hosted evidence

[#51](https://github.com/asifff113/The-Boss/pull/51) · `fix/tb-01-shared-ci` · `b967a5695d89d7d8a831a84134539dfe03b10985` on main. [R1 code pass](TB-01-review-handoff.md) still applies. Verified attempt 1 on the exact SHA. [Ubuntu](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908594031), [macOS](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908594078), [Windows](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908594328) and [two screens](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908593738) all finished successfully. Claude owns attempt 2. Hold until it passes on this same revision.

## TB-02 · Changes needed

[#20](https://github.com/asifff113/The-Boss/pull/20) · `fix/tb-02-workflow-preview` · `f173557b62ad0db7c239429d516e6b78b1f841f7` based on `a60ed529`. [Hosted run](https://github.com/asifff113/The-Boss/actions/runs/53252725077) failed Ubuntu and macOS. Keep #20 as the candidate over #13.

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

**The new notice wait cannot succeed.** The [renderer fixture](https://github.com/asifff113/The-Boss/blob/f173557b62ad0db7c239429d516e6b78b1f841f7/app/bar.js#L304-L343) returned mode `idle`, sheet kind `notice`, hidden false on a preview end. [Step 13](https://github.com/asifff113/The-Boss/blob/f173557b62ad0db7c239429d516e6b78b1f841f7/scripts/check-continuous-voice.js#L599-L607) waits for mode `notice`. Wait for the visible preview sheet before Escape. No local Electron run.

## TB-03 · Changes needed

[#14](https://github.com/asifff113/The-Boss/pull/14) `fix/hey-tv-wake-alias` at `1c950442ff598c2f7598f284b0857e67687ad27c` on `a60ed529`, and [#15](https://github.com/asifff113/The-Boss/pull/15) `fix/tb-03-wake-followup` at `15edcc78de09dfc755b782642de86dcc18c1aeb5`. The child descends from `1d08dd46` and carries the same Chrome assertion change. [Parent CI](https://github.com/asifff113/The-Boss/actions/runs/53252848783) and [child CI](https://github.com/asifff113/The-Boss/actions/runs/53252848409) lack full passes. The stacked two-screen check was skipped.

Gate, wake, session and bar tests passed 95/95 and 97/97 respectively, plus the child’s listener test. Both wake spellings work with the setting off in Keep listening. Suffix filler and noise now produce zero requests. The inline suffix, manual dictation and Stop controls pass.

**Armed fallback.** In [the listener harness](https://github.com/asifff113/The-Boss/blob/15edcc78de09dfc755b782642de86dcc18c1aeb5/test/typed-command.test.js#L2332-L2355), use now 1000, armedUntil 21000, wakeEnabled false and wakeFree true. On fresh openings, “Hey TV show was great last night”, “Hey TVGuide” and “I said Hey TV open Chrome” each submitted the entire sentence once. The [explicit branch](https://github.com/asifff113/The-Boss/blob/15edcc78de09dfc755b782642de86dcc18c1aeb5/app/voice-gate.js#L435-L459) accepts rejected prefixes and reported speech. B should reject these while retaining “write an email that says hey TV fans welcome”.

**Chrome fixture.** [The new assertion](https://github.com/asifff113/The-Boss/blob/15edcc78de09dfc755b782642de86dcc18c1aeb5/scripts/check-continuous-voice.js#L639-L644) expects launch with “Chrome”. All three parsers returned lowercase `chrome`. [Only Linux uses driver.launch](https://github.com/asifff113/The-Boss/blob/15edcc78de09dfc755b782642de86dcc18c1aeb5/app/main.js#L3954-L3982). macOS logs open and the Windows mock misses Chrome. B should stub all platform launch paths and check one fresh event per command.
