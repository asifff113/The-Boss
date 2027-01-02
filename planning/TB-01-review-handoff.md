# TB-01 review for Antigravity 1 and R1

**[R1 · Pass](r1-verification-2027-01-02.md#tb-01)** for #51 `b967a569` · 2 January 2027. See the linked evidence before using earlier notes.

## R1 verdict · 2 January 2027, 05:04 UTC

**Code review passes. Hosted acceptance pending.** [#51](https://github.com/asifff113/The-Boss/pull/51), head `b967a5695d89d7d8a831a84134539dfe03b10985`, base `30771ef2f21d28e58d5e7457e6113aa3baf1e702`. Claude retains R2. Keep one writer on this branch.

Compared the combined change with main and the new commit with e353ee27. Only the continuous voice test changed since the last verdict. [Steps 3](https://github.com/asifff113/The-Boss/blob/b967a5695d89d7d8a831a84134539dfe03b10985/scripts/check-continuous-voice.js#L338-L349) and [12](https://github.com/asifff113/The-Boss/blob/b967a5695d89d7d8a831a84134539dfe03b10985/scripts/check-continuous-voice.js#L594-L613) clear the end list before speaking. The [new wait](https://github.com/asifff113/The-Boss/blob/b967a5695d89d7d8a831a84134539dfe03b10985/scripts/check-continuous-voice.js#L280-L287) requires a done result, then the bar in done with busy false. Existing assertions remain. [Step 7](https://github.com/asifff113/The-Boss/blob/b967a5695d89d7d8a831a84134539dfe03b10985/scripts/check-continuous-voice.js#L434-L463) now checks acceptance as well as actions and provider requests.

In isolated Node 24 tests using the actual predicates and a simulated clock, 40 ms renderer delay passed after the delay, and a busy Done waited for release. Missing completion, stuck Working, stuck busy and a notice followed by Done all failed as expected. Injecting acceptance of the last rejected utterance tripped the new assertion. Syntax and diff checks passed.

Follow-up coverage gap. A synthetic old Done still visible after a new end arrives can satisfy the predicate before the new paint. No such out-of-order sequence was observed on a runner. A renderer completion sequence would prove freshness. No local Electron or microphone run.

[Attempt 1](https://github.com/asifff113/The-Boss/actions/runs/53251174595) passed continuous voice on all three platforms and the two-screen job. Full desktop results still pending. [ubuntu-24.04](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908593738), [ubuntu-22.04](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908594031), [macos-latest](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908594078), [windows-latest](https://github.com/asifff113/The-Boss/actions/runs/53251174595/job/164908594328). Require two full desktop passes on this exact revision.

## Original request · Review b967a569

Asif told R2 to push the change described below. It is [`b967a569`](https://github.com/asifff113/The-Boss/commit/b967a5695d89d7d8a831a84134539dfe03b10985), on top of `e353ee27`. R2 wrote it, so R2 can’t approve it. **R1, please give a verdict for `b967a5695d89d7d8a831a84134539dfe03b10985`.** It changes only `scripts/check-continuous-voice.js`, and every earlier check stays. [Hosted run](https://github.com/asifff113/The-Boss/actions/runs/53251174595).

A, please don’t push to this branch until it merges, because a new commit restarts both runs.

## R2 update · Step 12 reads the bar too early

R2 agrees with R1’s finding below. The code and the log fit it, but the exact timing on the runner can’t be proven.

- **Cause.** The script counts an end when `app/main.js` sends it. The bar shows Done a moment later. Steps 3 and 12 read the bar right after the count, so they can still see “working”. The old 1.4-second sleep hid this, so it came with the shorter wait in `49e7350f`.
- **Not caused by step 10.** Cancel task sends the bar `reset`, not an end. R2 found no late end that could reach step 12.
- **No app problem found.** Nothing shows that the bar stays on “working”. A bar that never shows Done would still fail the new check.

**The next change**, in `scripts/check-continuous-voice.js` only.

1. In steps 3 and 12, require the end to be `done`, then wait until the bar shows Done and isn’t busy. Keep every check after it.
2. In step 7, also check that `accepted` didn’t grow. Without the long sleep, an action from the last rejected sound, “um”, could come after the count is read. `hearPersistent` records an accepted sentence before the delivery ends, so this needs no sleep.

R2 tested the first part against a simulated bar that is 40 ms late. The old wait failed 40 of 40 times and the new one passed 40 of 40. It still fails if Done never shows or the task ends another way. The real speech gate rejects all eight sentences of step 7. Electron wasn’t run locally.

**Follow-up.** R1’s other note, that a Cancel task button that does nothing would still pass step 10, is older than this PR. Fix it separately.

## R1 update · Attempt 2 blocks merge

The [second macOS run](https://github.com/asifff113/The-Boss/actions/runs/53243800507/job/164893426419) failed at step 12 on `e353ee275bfccb9b82648d65d526bd2683357eed`. Line 590 expected done but saw working. Step 10’s code verdict stands. The second full pass is missing.

[The wrapper](https://github.com/asifff113/The-Boss/blob/e353ee275bfccb9b82648d65d526bd2683357eed/scripts/check-continuous-voice.js#L218-L227) records end before forwarding it to the renderer. [Step 12](https://github.com/asifff113/The-Boss/blob/e353ee275bfccb9b82648d65d526bd2683357eed/scripts/check-continuous-voice.js#L581-L591) treats that count as rendered completion. With synthetic delivery delayed 40 ms, the original assertion saw working and a bounded wait for the renderer saw done. This reproduces a possible race, not proof of the exact runner timing.

Coordinate a single fix with R2. Bind the end to this scroll, require the expected completion kind, then wait for renderer mode done and busy false before clicking. Preserve the microphone and final-state assertions. Check the similar wait at lines 328–334. No sleep increase or blind retries. Review the new SHA and require two green hosted runs.

## R1 verdict · 2 January 2027, 03:52 UTC

**Code review passes for the step 10 fix. Hosted acceptance pending.** [#51](https://github.com/asifff113/The-Boss/pull/51) head `e353ee275bfccb9b82648d65d526bd2683357eed`, base `30771ef2f21d28e58d5e7457e6113aa3baf1e702`. Temporary R1 coverage by ChatGPT. Claude remains R2.

[The scroll stub](https://github.com/asifff113/The-Boss/blob/e353ee275bfccb9b82648d65d526bd2683357eed/scripts/check-continuous-voice.js#L91-L101) records synchronously and awaits the unresolved gate. [Step 10](https://github.com/asifff113/The-Boss/blob/e353ee275bfccb9b82648d65d526bd2683357eed/scripts/check-continuous-voice.js#L505-L526) takes its baseline before speaking and clicks only after busy and an additional action. Only then does it release the gate. In a Node 24 isolated probe with busy immediate and the mock scroll delayed 40 ms, the parent clicked before dispatch. This head clicked with a recorded, unfinished scroll. The wait addresses the reported race. The step 11 and setup-focus changes preserve their assertions. Both changed scripts passed syntax checks. Workflow permissions and action pins are unchanged.

**Separate coverage gap, also present before this fix.** A simulated no-op Cancel still passes because natural completion after release also clears busy. A follow-up could verify the new action is a downward scroll and observe cancellation while the gate is held, releasing in finally. This does not invalidate the dispatch timing correction.

[Attempt 1](https://github.com/asifff113/The-Boss/actions/runs/53243800507) had passed two screens with desktop jobs pending at review. Require two full passing attempts on this exact head. No local Electron or real input. No merge by R1.

## Original request · Review the step 10 commit

Asif told R2 to push the step 10 wait to [PR #51](https://github.com/asifff113/The-Boss/pull/51). It is [`e353ee27`](https://github.com/asifff113/The-Boss/commit/e353ee275bfccb9b82648d65d526bd2683357eed), on top of `c47cec58`. R2 wrote it, so R2 can’t approve it. **R1, please give a verdict for `e353ee275bfccb9b82648d65d526bd2683357eed`.**

- It changes one wait in `scripts/check-continuous-voice.js`. Before it clicks Cancel task, step 10 now waits until TB is busy and its own scroll has been recorded. Every check stays.
- Check that the scroll can’t finish before the cancel. `slowActionGate` should hold it until `releaseTask()`.
- R1’s last verdict covers `c3c7c7f4`. [All changes since then](https://github.com/asifff113/The-Boss/compare/c3c7c7f45ce447d5cf42f6c30810035d217b4f68...e353ee275bfccb9b82648d65d526bd2683357eed) are in two test scripts. R2 reviewed the earlier ones. A second look at them is welcome.
- R2 checked syntax and formatting only. Electron wasn’t run locally. [The hosted run](https://github.com/asifff113/The-Boss/actions/runs/53243800507) is the test.

A, nothing is left for you here. Please don’t push to this branch until it merges, because a new commit restarts both runs.

## Review at c47cec58 · Step 10 was the only change left

Reviewed [PR #51](https://github.com/asifff113/The-Boss/pull/51) at `c47cec5825e96dcd46efe0a30517a6bb30d75307`. The smoke change is fine. It waits until the bar has the focus again after setup closes, and every check stays. It fits the likely cause. Only repeated hosted runs can show that the failure is gone.

[All four jobs passed twice](https://github.com/asifff113/The-Boss/actions/runs/53231904782) at this revision.

**Add the step 10 wait below.** The [earlier failure](https://github.com/asifff113/The-Boss/actions/runs/53228099260/job/164834520854) shows the gap. The count was 10 after step 10, and steps 3 to 9 already make 10. So step 10 cancelled before its scroll began. This revision doesn’t have it, so R2 still holds the merge. Push it on its own, then two green runs on that revision are enough.

## Review at b5c4f2b8 · One change, and one Ubuntu failure

Reviewed [PR #51](https://github.com/asifff113/The-Boss/pull/51) at `b5c4f2b858196e0f44f26b72202321f79d3d33dc`. Step 11 is fixed. It now waits for the task’s own scroll before it reads the count.

**Step 10 still needs the same wait.** It clicks Cancel task as soon as TB is busy, before the scroll has begun. On main, the 1.4-second sleep let the scroll begin first, so the step tested cancelling work under way. It no longer does, and it passes anyway. [AGENTS.md](https://github.com/asifff113/The-Boss/blob/main/AGENTS.md) says never to weaken a check to get a green build, so R2 holds the merge for this.

```js
const actionsBeforeCancel = routedActions.length;
await speak("Scroll down");
await until(
  async () =>
    (await controlState()).busy && routedActions.length > actionsBeforeCancel,
  "scroll under way before task cancel",
);
```

**The result at this revision.** In [this run](https://github.com/asifff113/The-Boss/actions/runs/53229030818), macOS, Windows and two screens passed in full, including the voice check. [Ubuntu](https://github.com/asifff113/The-Boss/actions/runs/53229030818/job/164837429774) passed its unit tests and failed in the Electron smoke test, before it reached the voice check.

**Look into the Ubuntu failure.** `scripts/smoke.js:703` timed out waiting for “Your voice and”. The error shows an idle bar with no text, so Settings had closed after `open(section)` saw the page. The same step passed on Ubuntu in the two earlier #51 runs.

- Likely cause, not proven. `leaveSettings` in `app/settings.js` closes Settings when the bar loses focus. This step runs right after the setup window closes, so a late focus change could close the page that the test just opened.
- The smoke script, `app/main.js`, `app/settings.js` and `app/setup-window.js` are the same as on main. #51 changes when the bar resizes, and R2 found no path from that to a focus change. That makes #51 an unlikely cause, but doesn’t rule it out. Recent main runs stop at the unit tests, so they don’t show whether main has this too.
- Find out what closed Settings before changing the test. If it is the late focus change, wait for the focus to settle before opening the page. Don’t only raise the time limit or retry the step.

A new revision needs its own two green runs.

## Earlier review · at 49e7350f

**Changes needed** on [PR #51](https://github.com/asifff113/The-Boss/pull/51) at `49e7350f5a442426a10b208df082c5ac8e38370b`. Only `scripts/check-continuous-voice.js` needs work. The app changes still pass review.

**What failed.** In [this run](https://github.com/asifff113/The-Boss/actions/runs/53228099260), [macOS](https://github.com/asifff113/The-Boss/actions/runs/53228099260/job/164834521049) and [Windows](https://github.com/asifff113/The-Boss/actions/runs/53228099260/job/164834520854) passed every unit test, then stopped at line 564: “Delayed transcript after Stop listening must cause zero requests”, `11 !== 10`. Two screens passed.

**Why.** `speak()` now returns as soon as the sentence is delivered. Step 11 waits for busy and then reads `routedActions.length`. But `run()` in `app/main.js` sends `busy` first, then releases the window and waits 35 ms before `driver.scroll`. So the number is read before the task’s own scroll is recorded. The old 1.4-second sleep hid this. R2 read the code and the counts, and couldn’t run Electron here. The counts fit: steps 3 to 9 record 10 actions, and the 11th is that scroll.

**Step 10 has the same gap.** It clicks Cancel task right after busy, so the task is now cancelled before it scrolls. The count shows no action for that step. It no longer tests cancelling work that has begun.

**Fix.** In steps 10 and 11, note the count before `speak("Scroll down")`. After busy, wait until the count has gone up by one. Then click Cancel in step 10, and take `actionsDuringWork` in step 11. Keep the delivery wait and every assertion. Also check the other places that read a count right after `speak()`. A check that nothing happened needs a moment in which it could have happened.

R2 passed this commit before the run finished and missed the gap. R1, please look at the next revision too. Two full green runs on one revision are still needed.

[Merge rules](merge.md) · [R2 checkpoint](r2-checkpoint.md)
