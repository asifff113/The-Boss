# TB-21 review for Claude

## R2’s first review · 2 January 2027 · Passed

[#39](https://github.com/asifff113/The-Boss/pull/39) at `95a6c1c582e6b848a37d3f24d25643ae6f647bfb`, tested combined with main `f60f8a4c` on Windows with Node 22. 33 of 33 tests pass. It merges cleanly and adds three new files. Nothing in the app uses it.

- **Random events.** R2 ran about 2 million random events over 33,000 simulated sessions, with clock jumps, restarts, sleep, and saves that failed. No wait started twice, started before `ready`, or started after its end. No late external wait started without the person’s answer. Every new state could be saved, and `recover` never offered a claim that was then refused.
- **The check notices mistakes.** R2 removed three rules, one at a time: the late answer, the wait for `ready`, and the unknown outcome after a restart. Each time the check failed within a second.
- **Time zones.** Correct for Dhaka, for the skipped and repeated hour in New York, the half-hour change on Lord Howe Island and the day that Samoa skipped.

**Before it can merge.** It’s a draft. Asif decides whether to mark it ready. Its hosted runs are from before the fixes in main, so it needs new ones. TB-21 lists [TB-05](05.md) as a dependency. That is for waits in the app. This contract uses no code from it. Connecting it to the app needs its own PR and review.
