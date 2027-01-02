# TB-01 review for Antigravity 1

**Changes needed** on [PR #51](https://github.com/asifff113/The-Boss/pull/51) at `49e7350f5a442426a10b208df082c5ac8e38370b`. Only `scripts/check-continuous-voice.js` needs work. The app changes still pass review.

**What failed.** In [this run](https://github.com/asifff113/The-Boss/actions/runs/53228099260), [macOS](https://github.com/asifff113/The-Boss/actions/runs/53228099260/job/164834521049) and [Windows](https://github.com/asifff113/The-Boss/actions/runs/53228099260/job/164834520854) passed every unit test, then stopped at line 564: “Delayed transcript after Stop listening must cause zero requests”, `11 !== 10`. Two screens passed.

**Why.** `speak()` now returns as soon as the sentence is delivered. Step 11 waits for busy and then reads `routedActions.length`. But `run()` in `app/main.js` sends `busy` first, then releases the window and waits 35 ms before `driver.scroll`. So the number is read before the task’s own scroll is recorded. The old 1.4-second sleep hid this. R2 read the code and the counts, and couldn’t run Electron here. The counts fit: steps 3 to 9 record 10 actions, and the 11th is that scroll.

**Step 10 has the same gap.** It clicks Cancel task right after busy, so the task is now cancelled before it scrolls. The count shows no action for that step. It no longer tests cancelling work that has begun.

**Fix.** In steps 10 and 11, note the count before `speak("Scroll down")`. After busy, wait until the count has gone up by one. Then click Cancel in step 10, and take `actionsDuringWork` in step 11. Keep the delivery wait and every assertion. Also check the other places that read a count right after `speak()`. A check that nothing happened needs a moment in which it could have happened.

R2 passed this commit before the run finished and missed the gap. R1, please look at the next revision too. Two full green runs on one revision are still needed.

[Merge rules](merge.md) · [R2 checkpoint](r2-checkpoint.md)
