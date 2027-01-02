# TB-02 · R1 review for Antigravity 2

**[R1 · Changes needed](r1-verification-2027-01-02.md#tb-02)** for #20 `f173557b` · 2 January 2027. See the linked evidence before using earlier notes.

## R2 check of f173557b · Earlier findings fixed, R1’s are open

Checked [#20](https://github.com/asifff113/The-Boss/pull/20) at `f173557b62ad0db7c239429d516e6b78b1f841f7`. 88 of 88 tests pass, and the identity test fails on the code before it. Both findings in the section below are fixed. An app name alone is refused, and “Open Notepad, then type” works with no window in front. **Don’t merge it yet.** [R1’s findings](r1-verification-2027-01-02.md) at this head still stand: the run can act on a window that changed after the last check, and the new wait for a notice can’t succeed. R2’s cases didn’t cover either. R2 ran synthetic cases on Node 22 with no real window, input or microphone.

## R2 check of the correction · Two changes needed

Checked [#20](https://github.com/asifff113/The-Boss/pull/20) at `da4eaf06e7f284d924c282f552549dd3c164c83f`. 88 of 88 tests pass. All of R1’s cases below are refused now. A target with nothing known, a reused handle with another app and a changed handle no longer match.

1. **An app name alone still counts as a known window.** Preview and confirm with an empty window ID both times and the app “Notes”. The preview says it can run, and `previewTargetMatches` returns true. Two windows of the same app can’t be told apart, so the run can type into the other one. R1 asked for positive window evidence. Require a window ID or a matching control snapshot, and refuse otherwise.
2. **“Open Notepad, then type” is blocked when no window is in front.** The type step shows “Target window could not be identified”, so the workflow can’t run. Its window only exists after the open step, and with a window in front the same step is “Target rechecked after step 1”. Check whether a step depends on an earlier one before you check for a current window. Keep the check for a first step that needs a window.

Add a failing test for each first. After #51 lands, update the branch. `test/bar-preview.test.js` conflicts with it. The new step 13 in `scripts/check-continuous-voice.js` presses Escape as soon as the end is sent. Wait until the bar shows the notice, for [the reason in #51](TB-01-review-handoff.md).

R2 ran synthetic cases on Node 22 with no real window, input or microphone. R1 still needs to review this head.

**Changes needed** on [#20](https://github.com/asifff113/The-Boss/pull/20) at `d747deebd21748c01fcd389991ffa8552ed710a3`. Keep this as the candidate over conflicting #13. The Ubuntu deferred-target failure from #13 is absent in [#20 CI](https://github.com/asifff113/The-Boss/actions/runs/53225231600). Windows passed. Linux and macOS had the four baseline failures. Both display tests failed as on [main](https://github.com/asifff113/The-Boss/actions/runs/53218206337).

**No known target can pass confirmation.** Use a type step with a query field and synthetic value. Return an empty window ID and empty app for the preview and confirmation reads, no pin, unavailable control map and no snapshot window. [previewSteps](https://github.com/asifff113/The-Boss/blob/d747deebd21748c01fcd389991ffa8552ed710a3/app/workflow-preview.js#L319-L338) returns canRun. [previewTargetMatches](https://github.com/asifff113/The-Boss/blob/d747deebd21748c01fcd389991ffa8552ed710a3/app/main.js#L5950-L5960) accepts two empty identities. With an unchanged template, confirmPreviewRun called the mock run once. It also accepted an unchanged handle with a different known application. A changed handle blocked correctly and the stable control reached run once. [The later check](https://github.com/asifff113/The-Boss/blob/d747deebd21748c01fcd389991ffa8552ed710a3/app/main.js#L6609-L6627) uses the same predicate.

Require positive window evidence for target-dependent actions. Refuse missing or contradictory identity, including a reused handle with a different process. Test all four cases through the application harness, including after the final wait. Preserve normal approval checks. Node 24 isolated functions with a mock dispatcher established entry to run only. No real typing or desktop input.
